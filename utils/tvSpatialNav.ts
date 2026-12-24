/**
 * Spatial 2D D-Pad / Arrow-Key Navigation Engine
 * Enables intuitive Up/Down/Left/Right/Enter focus movement for TV remotes and
 * desktop/laptop keyboards across nav items, needful buttons, movie cards, and video controls.
 */

const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
    '[data-tv-focusable="true"]',
].join(', ');

type Direction = 'up' | 'down' | 'left' | 'right';

function isRangeOrSliderControl(el: Element | null): boolean {
    if (!el || !(el instanceof HTMLElement)) return false;
    if (el.getAttribute('role') === 'slider') return true;
    return el.tagName === 'INPUT' && ((el as HTMLInputElement).type || '').toLowerCase() === 'range';
}

function isEditableElement(el: Element | null): boolean {
    if (!el || !(el instanceof HTMLElement)) return false;
    const tag = el.tagName;
    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') {
        const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
        return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range'].includes(type);
    }
    return el.isContentEditable;
}

function getEffectiveZIndex(el: HTMLElement): number {
    let curr: HTMLElement | null = el;
    while (curr && curr !== document.documentElement) {
        const z = window.getComputedStyle(curr).zIndex;
        if (z !== 'auto') {
            const parsed = parseInt(z, 10);
            if (!Number.isNaN(parsed)) return parsed;
        }
        curr = curr.parentElement;
    }
    return 0;
}

function getActiveScopeRoot(): ParentNode {
    const dialogs = Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]')
    ).filter((el) => {
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') {
            return false;
        }
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    });

    if (dialogs.length > 0) {
        let topDialog = dialogs[dialogs.length - 1];
        let maxZ = getEffectiveZIndex(topDialog);
        for (let i = dialogs.length - 2; i >= 0; i--) {
            const z = getEffectiveZIndex(dialogs[i]);
            if (z > maxZ) {
                maxZ = z;
                topDialog = dialogs[i];
            }
        }
        return topDialog;
    }

    return document.body || document;
}

function isElementInteractable(el: HTMLElement, scopeRoot: ParentNode): boolean {
    if (el.dataset.tvSkip === 'true') return false;
    if (el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('inert')) return false;
    if (el.tabIndex < 0 && el.dataset.tvFocusable !== 'true') return false;

    // Never land on nested buttons/links inside a movie/show card or embed container
    if (el.parentElement?.closest('[data-tv-focusable="true"]')) {
        return false;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return false;

    const inFocusGroup = Boolean(el.closest('[data-tv-focus-group="true"]'));

    // Verify visibility and non-zero opacity up through descendants of scopeRoot
    let curr: HTMLElement | null = el;
    const stopAt = scopeRoot instanceof HTMLElement ? scopeRoot.parentElement : document.documentElement;
    while (curr && curr !== stopAt) {
        if (curr.getAttribute('aria-hidden') === 'true' || curr.hasAttribute('inert')) {
            return false;
        }
        const style = window.getComputedStyle(curr);
        if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
            return false;
        }
        // Skip opacity-0 hover overlays, but allow scopeRoot fade-in and player focus-group auto-hide bars
        if (curr !== scopeRoot && !inFocusGroup && parseFloat(style.opacity) <= 0.05) {
            return false;
        }
        if (curr === el && !inFocusGroup && style.pointerEvents === 'none') {
            return false;
        }
        curr = curr.parentElement;
    }

    // Occlusion check for elements currently inside the viewport (skip for player overlay groups waking on focus)
    if (!inFocusGroup) {
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        if (cx > 0 && cx < window.innerWidth && cy > 0 && cy < window.innerHeight) {
            const hit = document.elementFromPoint(cx, cy) as HTMLElement | null;
            if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) {
                return false;
            }
        }
    }

    return true;
}

function getFocusableElements(scopeRoot: ParentNode): HTMLElement[] {
    const raw = Array.from(scopeRoot.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    return raw.filter((el) => isElementInteractable(el, scopeRoot));
}

function pickDefaultTarget(candidates: HTMLElement[]): HTMLElement | null {
    if (candidates.length === 0) return null;
    return candidates.find((el) => el.dataset.tvAutofocus === 'true') || candidates[0];
}

function getCenter(rect: DOMRect) {
    return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
    };
}

function findBestCandidate(
    current: HTMLElement,
    candidates: HTMLElement[],
    direction: Direction
): HTMLElement | null {
    const curRect = current.getBoundingClientRect();
    const cur = getCenter(curRect);

    let best: HTMLElement | null = null;
    let bestScore = Infinity;

    for (const cand of candidates) {
        if (cand === current) continue;
        const rect = cand.getBoundingClientRect();
        const c = getCenter(rect);

        const dx = c.x - cur.x;
        const dy = c.y - cur.y;

        let primaryDist = 0;
        let perpDist = 0;
        let overlapsPerp = false;

        if (direction === 'left') {
            if (dx >= -4) continue;
            primaryDist = -dx;
            perpDist = Math.abs(dy);
            overlapsPerp = rect.bottom > curRect.top && rect.top < curRect.bottom;
        } else if (direction === 'right') {
            if (dx <= 4) continue;
            primaryDist = dx;
            perpDist = Math.abs(dy);
            overlapsPerp = rect.bottom > curRect.top && rect.top < curRect.bottom;
        } else if (direction === 'up') {
            if (dy >= -4) continue;
            primaryDist = -dy;
            perpDist = Math.abs(dx);
            overlapsPerp = rect.right > curRect.left && rect.left < curRect.right;
        } else {
            if (dy <= 4) continue;
            primaryDist = dy;
            perpDist = Math.abs(dx);
            overlapsPerp = rect.right > curRect.left && rect.left < curRect.right;
        }

        const isHorizontal = direction === 'left' || direction === 'right';
        if (isHorizontal && !overlapsPerp && perpDist > Math.max(curRect.height, rect.height) * 0.9) {
            continue;
        }

        const overlapBonus = overlapsPerp ? 0 : (isHorizontal ? 450 : 250);
        const score = isHorizontal
            ? primaryDist + perpDist * 3.5 + overlapBonus
            : primaryDist * 2.2 + perpDist * 0.7 + overlapBonus;

        if (score < bestScore) {
            bestScore = score;
            best = cand;
        }
    }

    return best;
}

export function initTvSpatialNavigation(): () => void {
    let lastFocusedEl: HTMLElement | null = null;
    let lastInputWasKeyboard = false;

    const clearKbdAttribute = () => {
        document.querySelectorAll<HTMLElement>('[data-kbd-focused="true"]').forEach((node) => {
            node.removeAttribute('data-kbd-focused');
        });
    };

    const handlePointerDown = () => {
        lastInputWasKeyboard = false;
        clearKbdAttribute();
    };

    const focusElement = (el: HTMLElement, highlight: boolean, scroll: boolean) => {
        clearKbdAttribute();
        if (highlight) {
            el.setAttribute('data-kbd-focused', 'true');
        }
        el.focus({ preventScroll: true });

        if (el.closest('#video-player-root')) {
            window.dispatchEvent(new CustomEvent('mydonkey-player-activity'));
            if (highlight && el.tagName === 'IFRAME') {
                window.dispatchEvent(new CustomEvent('mydonkey-iframe-focused'));
            }
        }

        if (scroll && el.tagName !== 'IFRAME') {
            const rect = el.getBoundingClientRect();
            const outOfComfortableView = rect.top < 84 || rect.bottom > window.innerHeight - 40;
            el.scrollIntoView({
                behavior: 'smooth',
                block: outOfComfortableView ? 'center' : 'nearest',
                inline: 'center',
            });
        }
        lastFocusedEl = el;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
        lastInputWasKeyboard = true;

        const keyMap: Record<string, Direction> = {
            ArrowUp: 'up',
            ArrowDown: 'down',
            ArrowLeft: 'left',
            ArrowRight: 'right',
        };

        const active = document.activeElement as HTMLElement | null;
        const scopeRoot = getActiveScopeRoot();

        // Wake auto-hiding player bars whenever navigating inside the player
        if (scopeRoot instanceof HTMLElement && scopeRoot.id === 'video-player-root') {
            window.dispatchEvent(new CustomEvent('mydonkey-player-activity'));
        }

        // Clear any stray text selection or Caret Browsing cursor on navigation keys
        if (keyMap[e.key]) {
            window.getSelection()?.removeAllRanges();
        }

        // Handle Enter / Space within foreground scope
        if (e.key === 'Enter' || e.key === ' ') {
            if (active && !scopeRoot.contains(active) && scopeRoot !== document.body && !isEditableElement(active)) {
                const candidates = getFocusableElements(scopeRoot);
                const fallback = pickDefaultTarget(candidates);
                if (fallback) {
                    e.preventDefault();
                    e.stopPropagation();
                    focusElement(fallback, true, false);
                }
                return;
            }
            if (active && active.tagName === 'IFRAME' && active.dataset.tvFocusable === 'true') {
                e.preventDefault();
                e.stopPropagation();
                active.focus();
                window.dispatchEvent(new CustomEvent('mydonkey-iframe-focused'));
                return;
            }
            if (active && scopeRoot.contains(active) && active.dataset.tvFocusable === 'true' && !isEditableElement(active)) {
                e.preventDefault();
                e.stopPropagation();
                active.click();
                return;
            }
        }

        const direction = keyMap[e.key];
        if (!direction) return;

        // Allow Left/Right keys to scrub timeline sliders and volume range inputs natively
        if (isRangeOrSliderControl(active) && scopeRoot.contains(active)) {
            if (direction === 'left' || direction === 'right') return;
        }

        // Allow native caret movement inside text inputs unless pressing Up/Down out of a single-line input
        if (isEditableElement(active) && scopeRoot.contains(active)) {
            if (direction === 'left' || direction === 'right') return;
            if (active?.tagName === 'TEXTAREA') return;
        }

        const candidates = getFocusableElements(scopeRoot);
        if (candidates.length === 0) return;

        e.preventDefault();
        e.stopPropagation();

        const current =
            active && active !== document.body && scopeRoot.contains(active) && candidates.includes(active)
                ? active
                : lastFocusedEl && scopeRoot.contains(lastFocusedEl) && candidates.includes(lastFocusedEl)
                    ? lastFocusedEl
                    : null;

        if (!current) {
            const first = pickDefaultTarget(candidates);
            if (first) focusElement(first, true, false);
            return;
        }

        const next = findBestCandidate(current, candidates, direction);
        if (next) {
            focusElement(next, true, true);
        } else if (scopeRoot instanceof HTMLElement && scopeRoot.scrollHeight > scopeRoot.clientHeight + 8) {
            scopeRoot.scrollBy({ top: direction === 'up' ? -180 : direction === 'down' ? 180 : 0, behavior: 'smooth' });
        } else if (direction === 'up') {
            window.scrollBy({ top: -180, behavior: 'smooth' });
        } else if (direction === 'down') {
            window.scrollBy({ top: 180, behavior: 'smooth' });
        }
    };

    const syncDialogFocus = () => {
        const scopeRoot = getActiveScopeRoot();
        if (scopeRoot === document.body || scopeRoot === document) return;
        const active = document.activeElement as HTMLElement | null;
        if (active && scopeRoot.contains(active) && active !== scopeRoot) return;

        const candidates = getFocusableElements(scopeRoot);
        const target = pickDefaultTarget(candidates);
        if (target) {
            focusElement(target, lastInputWasKeyboard, false);
        }
    };

    let syncTimerId: ReturnType<typeof setTimeout> | null = null;
    const observer = new MutationObserver((mutations) => {
        // Ignore text/attribute/player-timer ticks unless a new element tree was mounted
        let hasElementInsertion = false;
        for (const m of mutations) {
            for (let i = 0; i < m.addedNodes.length; i++) {
                if (m.addedNodes[i].nodeType === 1) {
                    hasElementInsertion = true;
                    break;
                }
            }
            if (hasElementInsertion) break;
        }
        if (!hasElementInsertion) return;

        if (syncTimerId !== null) clearTimeout(syncTimerId);
        syncTimerId = setTimeout(() => {
            syncTimerId = null;
            syncDialogFocus();
        }, 120);
    });

    if (document.body) {
        observer.observe(document.body, { childList: true, subtree: true });
    }

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('pointerdown', handlePointerDown, true);

    return () => {
        observer.disconnect();
        if (syncTimerId !== null) clearTimeout(syncTimerId);
        window.removeEventListener('keydown', handleKeyDown, true);
        window.removeEventListener('pointerdown', handlePointerDown, true);
        clearKbdAttribute();
    };
}
