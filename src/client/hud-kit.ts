import * as J from "jamango";

let root: HTMLDivElement | undefined;
let styleElement: HTMLStyleElement | undefined;
let toastElement: HTMLDivElement | undefined;
let toastHideAt = 0;

export function ensureHUDRoot() {
    if (!J.uiElement) return undefined;

    if (root && root.isConnected) return root;

    injectStyles();

    root = document.createElement("div");
    root.className = "jt-hud-root";
    J.uiElement.appendChild(root);

    return root;
}

export function createHUDPanel(className: string) {
    const hudRoot = ensureHUDRoot();
    if (!hudRoot) return undefined;

    const panel = document.createElement("div");
    panel.className = className;
    hudRoot.appendChild(panel);
    return panel;
}

export function createText(parent: HTMLElement, className: string, value = "") {
    const element = document.createElement("div");
    element.className = className;
    element.textContent = value;
    parent.appendChild(element);
    return element;
}

export function setText(element: HTMLElement | undefined, value: string) {
    if (!element) return;
    if (element.textContent === value) return;
    element.textContent = value;
}

export function setDisplay(
    element: HTMLElement | undefined,
    visible: boolean,
    display = "block",
) {
    if (!element) return;

    const next = visible ? display : "none";
    if (element.style.display === next) return;
    element.style.display = next;
}

export function showToast(message: string, durationSeconds: number, time: number) {
    const hudRoot = ensureHUDRoot();
    if (!hudRoot) return;

    if (!toastElement || !toastElement.isConnected) {
        toastElement = document.createElement("div");
        toastElement.className = "jt-toast";
        hudRoot.appendChild(toastElement);
    }

    setText(toastElement, message);
    setDisplay(toastElement, true);
    toastHideAt = time + Math.max(0.5, durationSeconds);
}

export function tickToast(time: number) {
    if (!toastElement) return;
    if (toastHideAt <= 0 || time < toastHideAt) return;

    toastHideAt = 0;
    setDisplay(toastElement, false);
}

export function positionClass(position: string) {
    switch (position) {
        case "top-left":
            return "jt-pos-top-left";
        case "bottom-left":
            return "jt-pos-bottom-left";
        case "bottom-right":
            return "jt-pos-bottom-right";
        default:
            return "jt-pos-top-right";
    }
}

function injectStyles() {
    if (!J.uiElement || (styleElement && styleElement.isConnected)) return;

    styleElement = document.createElement("style");
    styleElement.textContent = `
.jt-hud-root {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 1000;
    font-family: Inter, Arial, sans-serif;
    color: white;
}
.jt-panel {
    position: fixed;
    min-width: 128px;
    max-width: min(320px, calc(100vw - 32px));
    padding: 10px 12px;
    border-radius: 8px;
    background: rgba(14, 18, 26, 0.78);
    border: 1px solid rgba(255, 255, 255, 0.18);
    box-shadow: 0 12px 24px rgba(0, 0, 0, 0.24);
    backdrop-filter: blur(8px);
}
.jt-pos-top-left { top: 18px; left: 18px; }
.jt-pos-top-right { top: 18px; right: 18px; }
.jt-pos-bottom-left { bottom: 18px; left: 18px; }
.jt-pos-bottom-right { bottom: 18px; right: 18px; }
.jt-label {
    color: rgba(255, 255, 255, 0.72);
    font-size: 12px;
    line-height: 16px;
}
.jt-value {
    margin-top: 2px;
    font-size: 24px;
    line-height: 30px;
    font-weight: 800;
}
.jt-timer {
    top: 18px;
    left: 50%;
    transform: translateX(-50%);
    text-align: center;
}
.jt-toast {
    position: fixed;
    top: 76px;
    left: 50%;
    transform: translateX(-50%);
    max-width: min(560px, calc(100vw - 32px));
    padding: 12px 16px;
    border-radius: 8px;
    background: rgba(18, 24, 34, 0.88);
    border: 1px solid rgba(255, 255, 255, 0.18);
    font-size: 16px;
    line-height: 22px;
    text-align: center;
    box-shadow: 0 12px 24px rgba(0, 0, 0, 0.25);
}
.jt-leaderboard-title {
    font-size: 13px;
    line-height: 18px;
    font-weight: 800;
    margin-bottom: 6px;
}
.jt-leaderboard-row {
    display: grid;
    grid-template-columns: 22px minmax(72px, 1fr) auto;
    gap: 8px;
    align-items: center;
    min-height: 22px;
    font-size: 13px;
    line-height: 18px;
}
.jt-dialogue-backdrop {
    position: fixed;
    inset: 0;
    display: none;
    align-items: flex-end;
    justify-content: center;
    padding: 24px;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0), rgba(0, 0, 0, 0.32));
}
.jt-dialogue-panel {
    width: min(720px, calc(100vw - 32px));
    padding: 18px 20px;
    border-radius: 8px;
    background: rgba(14, 18, 26, 0.9);
    border: 1px solid rgba(255, 255, 255, 0.18);
    box-shadow: 0 18px 36px rgba(0, 0, 0, 0.32);
}
.jt-dialogue-title {
    font-size: 15px;
    line-height: 20px;
    font-weight: 800;
    margin-bottom: 8px;
}
.jt-dialogue-line {
    min-height: 46px;
    font-size: 18px;
    line-height: 24px;
}
.jt-dialogue-hint {
    margin-top: 10px;
    color: rgba(255, 255, 255, 0.62);
    font-size: 12px;
    line-height: 16px;
}
.jt-vehicle-hint {
    position: fixed;
    left: 50%;
    bottom: 24px;
    transform: translateX(-50%);
    padding: 12px 18px;
    border-radius: 8px;
    background: rgba(14, 18, 26, 0.82);
    border: 1px solid rgba(255, 255, 255, 0.2);
    font-size: 15px;
    line-height: 20px;
    font-weight: 800;
    text-align: center;
}
`;
    J.uiElement.appendChild(styleElement);
}
