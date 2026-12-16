export const SMART_TV_UA_REGEX =
    /SmartTV|Tizen|Web0S|WebOS|Android TV|GoogleTV|BRAVIA|AFT[A-Z0-9]*|FireTV|CrKey|Roku|Viera|NetCast|Xbox|PlayStation|HbbTV|MIBOX|SHIELD|\bTV\b/i;

export function isTvDevice(): boolean {
    if (typeof window === 'undefined') return false;

    try {
        if ((window as any).MyDonkeyAndroid?.isTv?.()) {
            return true;
        }
    } catch {}

    try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('tv') === '1') {
            sessionStorage.setItem('mydonkey_tv_mode', '1');
            return true;
        }
        if (params.get('tv') === '0') {
            sessionStorage.removeItem('mydonkey_tv_mode');
        }
        if (sessionStorage.getItem('mydonkey_tv_mode') === '1') {
            return true;
        }
    } catch {}

    const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
    return SMART_TV_UA_REGEX.test(ua);
}

export interface VoiceSearchCallbacks {
    onResult: (transcript: string) => void;
    onListeningChange?: (listening: boolean) => void;
    onError?: (message: string) => void;
}

/**
 * Starts speech-to-text search using native Android Speech Recognizer inside the APK
 * (ideal for Android TV remotes) or the Web Speech API on standard browsers.
 */
export function startVoiceSearch({
    onResult,
    onListeningChange,
    onError,
}: VoiceSearchCallbacks): () => void {
    if (typeof window === 'undefined') return () => {};

    const androidBridge = (window as any).MyDonkeyAndroid;
    if (androidBridge?.startVoiceSearch) {
        let cleaned = false;
        const onNativeResult = (evt: Event) => {
            if (cleaned) return;
            cleaned = true;
            window.removeEventListener('mydonkey-voice-search', onNativeResult);
            onListeningChange?.(false);

            const detail = (evt as CustomEvent)?.detail || {};
            if (detail.error) {
                onError?.(String(detail.error));
                return;
            }
            const transcript = String(detail.query || '').trim();
            if (transcript) {
                onResult(transcript);
            }
        };

        window.addEventListener('mydonkey-voice-search', onNativeResult);
        onListeningChange?.(true);
        try {
            androidBridge.startVoiceSearch();
        } catch (err: any) {
            cleaned = true;
            window.removeEventListener('mydonkey-voice-search', onNativeResult);
            onListeningChange?.(false);
            onError?.(err?.message || 'Unable to start voice search.');
        }

        return () => {
            cleaned = true;
            window.removeEventListener('mydonkey-voice-search', onNativeResult);
            onListeningChange?.(false);
        };
    }

    const SpeechRecognitionCtor =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
        onError?.('Voice search is not supported in this browser.');
        return () => {};
    }

    try {
        const recognition = new SpeechRecognitionCtor();
        recognition.lang = navigator.language || 'en-US';
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;

        let settled = false;
        onListeningChange?.(true);

        recognition.onresult = (event: any) => {
            settled = true;
            const transcript = String(event?.results?.[0]?.[0]?.transcript || '').trim();
            onListeningChange?.(false);
            if (transcript) {
                onResult(transcript);
            }
        };

        recognition.onerror = (event: any) => {
            settled = true;
            onListeningChange?.(false);
            const code = event?.error;
            if (code === 'not-allowed' || code === 'service-not-allowed') {
                onError?.('Microphone permission denied. Allow mic access to search by voice.');
            } else if (code !== 'aborted' && code !== 'no-speech') {
                onError?.('Could not hear clearly. Please try again.');
            }
        };

        recognition.onend = () => {
            if (!settled) {
                onListeningChange?.(false);
            }
        };

        recognition.start();

        return () => {
            try {
                recognition.abort();
            } catch {}
            onListeningChange?.(false);
        };
    } catch (err: any) {
        onListeningChange?.(false);
        onError?.(err?.message || 'Unable to start microphone.');
        return () => {};
    }
}
