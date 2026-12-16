import admin from 'firebase-admin';

// Helper to initialize Admin SDK
function getAdminApp() {
    if (admin.apps.length > 0) return admin.app();

    if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
        throw new Error('FIREBASE_SERVICE_ACCOUNT is missing in your environment variables');
    }

    let serviceAccount;
    try {
        serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
        if (serviceAccount.private_key) {
            serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
        }
    } catch (e) {
        throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON');
    }

    return admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
    });
}

function sendJson(res, statusCode, payload) {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(payload));
}

function parseExpiresAt(raw) {
    if (!raw) return null;
    if (typeof raw.toDate === 'function') return raw.toDate();
    if (raw instanceof Date) return raw;
    if (typeof raw === 'number' || typeof raw === 'string') return new Date(raw);
    if (typeof raw._seconds === 'number') return new Date(raw._seconds * 1000);
    return null;
}

export default async function handler(req, res) {
    // CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        res.statusCode = 200;
        res.end();
        return;
    }

    try {
        const app = getAdminApp();
        const db = app.firestore();
        const auth = app.auth();

        // GET /api/approve-qr?sessionId=123456 -> Poll status & customToken (fallback for TVs/browsers where WebChannel stalls)
        if (req.method === 'GET') {
            let sessionId = req.query?.sessionId;
            if (!sessionId && req.url) {
                try {
                    const parsedUrl = new URL(req.url, 'http://localhost');
                    sessionId = parsedUrl.searchParams.get('sessionId') || '';
                } catch {}
            }

            sessionId = String(sessionId || '').trim();
            if (!/^\d{6}$/.test(sessionId)) {
                return sendJson(res, 400, { error: 'Valid 6-digit sessionId is required' });
            }

            const sessionRef = db.collection('qr_sessions').doc(sessionId);
            const docSnap = await sessionRef.get();
            if (!docSnap.exists) {
                return sendJson(res, 404, { error: 'Session not found' });
            }

            const data = docSnap.data() || {};
            const expiresAt = parseExpiresAt(data.expiresAt);
            if (expiresAt && expiresAt < new Date() && data.status === 'pending') {
                await sessionRef.update({ status: 'expired' }).catch(() => {});
                return sendJson(res, 200, { status: 'expired' });
            }

            const responsePayload = {
                status: data.status || 'pending'
            };

            if (data.status === 'approved' && data.customToken) {
                responsePayload.customToken = data.customToken;
            }

            return sendJson(res, 200, responsePayload);
        }

        if (req.method !== 'POST') {
            return sendJson(res, 405, { error: 'Method Not Allowed' });
        }

        // Parse body manually if needed (Vite dev server)
        let body = req.body;
        if (!body) {
            const chunks = [];
            for await (const chunk of req) {
                chunks.push(chunk);
            }
            const rawBody = Buffer.concat(chunks).toString();
            if (rawBody) {
                try {
                    body = JSON.parse(rawBody);
                } catch {
                    return sendJson(res, 400, { error: 'Invalid JSON request body' });
                }
            }
        } else if (typeof body === 'string') {
            try {
                body = JSON.parse(body);
            } catch {
                return sendJson(res, 400, { error: 'Invalid JSON request body' });
            }
        }

        const { action = 'approve', sessionId: rawSessionId, deviceName, targetDevice } = body || {};
        const sessionId = String(rawSessionId || '').trim();

        // POST { action: 'create' } -> Server-side QR session creation fallback for strict browsers/TVs
        if (action === 'create') {
            if (!/^\d{6}$/.test(sessionId)) {
                return sendJson(res, 400, { error: 'Valid 6-digit sessionId is required' });
            }

            const sessionRef = db.collection('qr_sessions').doc(sessionId);
            const existing = await sessionRef.get();
            if (existing.exists) {
                const existingData = existing.data() || {};
                const existingExp = parseExpiresAt(existingData.expiresAt);
                if (existingData.status === 'pending' && existingExp && existingExp > new Date()) {
                    return sendJson(res, 409, { error: 'Session ID collision, please retry' });
                }
            }

            const expiresAt = new Date(Date.now() + 120 * 1000);
            await sessionRef.set({
                sessionId,
                status: 'pending',
                targetDevice: typeof targetDevice === 'string' ? targetDevice.slice(0, 80) : 'Web / TV Browser',
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                expiresAt
            });

            return sendJson(res, 200, { success: true, sessionId, expiresAt: expiresAt.toISOString() });
        }

        // POST (approve) -> Verify caller Firebase ID Token so anonymous/forged UIDs cannot approve
        const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
        const tokenMatch = typeof authHeader === 'string' ? authHeader.match(/^Bearer\s+(.+)$/i) : null;
        if (!tokenMatch) {
            return sendJson(res, 401, { error: 'Authentication required. Please sign in to approve this device.' });
        }

        let decoded;
        try {
            decoded = await auth.verifyIdToken(tokenMatch[1]);
        } catch (err) {
            return sendJson(res, 401, { error: 'Your sign-in session expired. Please sign in again.' });
        }

        if (decoded?.firebase?.sign_in_provider === 'anonymous') {
            return sendJson(res, 403, { error: 'Guest accounts cannot approve QR logins. Sign in with Email or Google first.' });
        }

        const verifiedUid = decoded.uid;
        if (!/^\d{6}$/.test(sessionId)) {
            return sendJson(res, 400, { error: 'Please enter a valid 6-digit QR Session ID.' });
        }

        const sessionRef = db.collection('qr_sessions').doc(sessionId);
        const docSnap = await sessionRef.get();

        if (!docSnap.exists) {
            return sendJson(res, 404, { error: 'Code not found. Refresh the QR code on the other device and try again.' });
        }

        const data = docSnap.data() || {};

        // Expiration check
        const expiresAt = parseExpiresAt(data.expiresAt);
        if (expiresAt && expiresAt < new Date()) {
            await sessionRef.update({ status: 'expired' }).catch(() => {});
            return sendJson(res, 410, { error: 'This QR code has expired. Refresh the code on the other device.' });
        }

        if (data.status === 'expired') {
            return sendJson(res, 410, { error: 'This QR code has expired. Refresh the code on the other device.' });
        }

        if (data.status === 'approved') {
            if (data.userId === verifiedUid) {
                return sendJson(res, 200, { success: true });
            }
            return sendJson(res, 409, { error: 'This QR session was already claimed by another device.' });
        }

        // Generate Custom Token for verified user
        const customToken = await auth.createCustomToken(verifiedUid);

        // Update Firestore
        await sessionRef.update({
            status: 'approved',
            userId: verifiedUid,
            customToken,
            deviceName: typeof deviceName === 'string' && deviceName.trim() ? deviceName.trim().slice(0, 80) : 'Web Browser',
            approvedAt: admin.firestore.FieldValue.serverTimestamp()
        });

        // Add to user sessions
        await db.collection('user_sessions').doc(sessionId).set({
            userId: verifiedUid,
            sessionId,
            deviceName: typeof deviceName === 'string' && deviceName.trim() ? deviceName.trim().slice(0, 80) : 'Web Browser',
            targetDevice: data.targetDevice || 'Device',
            lastActiveAt: admin.firestore.FieldValue.serverTimestamp(),
            type: 'web'
        }, { merge: true }).catch(() => {});

        return sendJson(res, 200, { success: true });
    } catch (error) {
        console.error('QR API Error:', error);
        return sendJson(res, 500, {
            error: error?.message || 'Internal Server Error'
        });
    }
}
