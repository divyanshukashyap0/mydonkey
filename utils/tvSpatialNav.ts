import { isTvDevice } from './tvMode';

type Direction = 'up' | 'down' | 'left' | 'right';

const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
    '[data-tv-focusable="true"]',
].join(', ');

function getActiveScopeRoot(): ParentNode {
    const modals = Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"], #video-player-root')
    ).filter((el) => {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
    });

    if (modals.length > 0) {
        return modals[modals.length - 1];
    }
    return document;
}

function getFocusableElements(root: ParentNode): HTMLElement[] {
    const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    return nodes.filter((el) => {
        if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
        if (el.tabIndex < 0 && !el.hasAttribute('data-tv-focusable')) return false;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') return false;
        const rect = el.getBoundingClientRect();
        return rect.width >= 6 && rect.height >= 6;
    });
}

function findBestCandidate(current: HTMLElement | null, dir: Direction, candidates: HTMLElement[]): HTMLElement | null {
    if (candidates.length === 0) return null;
    if (!current || !candidates.includes(current)) {
        return candidates[0];
    }

    const cur = current.getBoundingClientRect();
    const curCx = cur.left + cur.width / 2;
    const curCy = cur.top + cur.height / 2;

    let best: HTMLElement | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const el of candidates) {
        if (el === current) continue;
        const rect = el.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;

        let primaryDist = 0;
        let perpDist = 0;
        let isValidDirection = false;

        switch (dir) {
            case 'right':
                isValidDirection = cx > curCx + 4;
                primaryDist = Math.max(0, rect.left - cur.right) + (cx - curCx) * 0.5;
                perpDist = Math.abs(cy - curCy);
                break;
            case 'left':
                isValidDirection = cx < curCx - 4;
                primaryDist = Math.max(0, cur.left - rect.right) + (curCx - cx) * 0.5;
                perpDist = Math.abs(cy - curCy);
                break;
            case 'down':
                isValidDirection = cy > curCy + 4;
                primaryDist = Math.max(0, rect.top - cur.bottom) + (cy - curCy) * 0.5;
                perpDist = Math.abs(cx - curCx);
                break;
            case 'up':
                isValidDirection = cy < curCy - 4;
                primaryDist = Math.max(0, cur.top - rect.bottom) + (curCy - cy) * 0.5;
                perpDist = Math.abs(cx - curCx);
                break;
        }

        if (!isValidDirection) continue;

        // Heavily prefer candidates aligned along the navigation corridor
        const overlapBonus =
            dir === 'left' || dir === 'right'
                ? rect.bottom > cur.top && rect.top < cur.bottom ? 0 : 180
                : rect.right > cur.left && rect.left < cur.right ? 0 : 180;

        const score = primaryDist + perpDist * 2.4 + overlapBonus;
        if (score < bestScore) {
            bestScore = score;
            best = el;
        }
    }

    return best;
}

/**
 * Installs 2D spatial D-pad arrow navigation for Smart TVs / Android TV remotes.
 */
export function initTvSpatialNavigation(): () => void {
    if (typeof window === 'undefined' || !isTvDevice()) {
        return () => {};
    }

    document.documentElement.classList.add('tv-mode');

    const handleKeyDown = (e: KeyboardEvent) => {
        const keyMap: Record<string, Direction> = {
            ArrowUp: 'up',
            ArrowDown: 'down',
            ArrowLeft: 'left',
            ArrowRight: 'right',
        };
        const dir = keyMap[e.key];
        if (!dir) return;

        const active = document.activeElement as HTMLElement | null;
        const tag = active?.tagName?.toUpperCase() || '';

        // Let text inputs keep Left/Right cursor movement unless hitting Up/Down to escape input
        if (tag === 'TEXTAREA' || active?.isContentEditable) return;
        if (tag === 'INPUT') {
            const input = active as HTMLInputElement;
            const isTextInput = !['button', 'submit', 'reset', 'checkbox', 'radio'].includes(input.type);
            if (isTextInput && (dir === 'left' || dir === 'right')) {
                return;
            }
        }
        if (tag === 'IFRAME') return;

        const scopeRoot = getActiveScopeRoot();
        const candidates = getFocusableElements(scopeRoot);
        if (candidates.length === 0) return;

        const next = findBestCandidate(active, dir, candidates);
        if (next) {
            e.preventDefault();
            next.focus({ preventScroll: true });
            next.scrollIntoView({
                behavior: 'smooth',
                block: 'nearest',
                inline: 'nearest',
            });
        }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
        window.removeEventListener('keydown', handleKeyDown, { capture: true });
        document.documentElement.classList.remove('tv-mode');
    };
}
