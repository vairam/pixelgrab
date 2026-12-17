import { Component, HostListener, signal } from "@angular/core";
import { invoke } from "@tauri-apps/api/core";
import { confirm } from "@tauri-apps/plugin-dialog";
import { ScreenCapture } from "./capture.types";

@Component({
  selector: "app-capture-home",
  standalone: true,
  template: `
    <main class="home-shell">
      <header class="brand">
        <div class="brand-mark">P</div>
        <div>
          <div class="brand-title">pixelgrab</div>
          <div class="brand-subtitle">A quieter way to capture your screen</div>
        </div>
        <button class="exit-button" type="button" (click)="requestExit()">Exit</button>
      </header>

      <section class="capture-card">
        <div class="eyebrow">QUICK CAPTURE</div>
        <h1>What would you like to capture?</h1>
        <p>Displays are frozen before the selection overlay opens.</p>
        <button class="capture-button" type="button" (click)="capture()">
          <span class="capture-icon">⌗</span>
          Select an area
          <span class="shortcut">Ctrl ⇧ 4</span>
        </button>
        @if (error()) {
          <div class="error-message" role="alert">{{ error() }}</div>
        }
      </section>

      <footer>Private by design <span>·</span> Captures stay on this device</footer>
    </main>
  `,
  styles: [`
    :host { display: block; min-height: 100%; }
    .home-shell { box-sizing: border-box; display: flex; min-height: 100vh; flex-direction: column; align-items: center; padding: 48px 24px 24px; background: radial-gradient(ellipse at 50% 45%, #202125 0, #101113 58%); }
    .brand { display: flex; align-items: center; gap: 12px; width: min(100%, 720px); }
    .exit-button { margin-left: auto; padding: 8px 13px; border: 1px solid #38393e; border-radius: 9px; background: #1c1d20; color: #c9cacf; cursor: pointer; font-size: 12px; }
    .exit-button:hover { border-color: #64656b; background: #292a2e; color: #fff; }
    .brand-mark { display: grid; width: 40px; height: 40px; place-items: center; border-radius: 13px; background: #d7ff70; color: #14170e; font-size: 21px; font-weight: 800; }
    .brand-title { font-size: 16px; font-weight: 700; letter-spacing: -.03em; }
    .brand-subtitle { margin-top: 3px; color: #898b91; font-size: 12px; }
    .capture-card { box-sizing: border-box; width: min(100%, 540px); margin: auto; padding: 42px; border: 1px solid #303136; border-radius: 24px; background: rgba(26, 27, 30, .88); box-shadow: 0 24px 80px #0005; }
    .eyebrow { color: #b7dc67; font-size: 10px; font-weight: 800; letter-spacing: .16em; }
    h1 { margin: 14px 0 8px; font-size: 28px; letter-spacing: -.045em; }
    p { margin: 0 0 30px; color: #a4a5aa; font-size: 14px; }
    .capture-button { display: flex; width: 100%; align-items: center; gap: 13px; padding: 15px 16px; border: 0; border-radius: 13px; background: #d7ff70; color: #161a0e; cursor: pointer; font-weight: 700; text-align: left; }
    .capture-button:hover { background: #e2ff9c; }
    .capture-icon { font-size: 22px; }
    .shortcut { margin-left: auto; padding: 5px 8px; border-radius: 7px; background: #c6ec60; font-size: 11px; }
    .error-message { margin-top: 16px; color: #ff9a9a; font-size: 13px; }
    footer { color: #72747a; font-size: 11px; }
    footer span { padding: 0 5px; color: #b7dc67; }
  `],
})
export class CaptureHomeComponent {
  readonly error = signal("");
  private exitPromptOpen = false;

  @HostListener("window:keydown", ["$event"])
  onKeyDown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      void this.requestExit();
    }
  }

  async requestExit(): Promise<void> {
    if (this.exitPromptOpen) return;
    this.exitPromptOpen = true;
    this.error.set("");
    try {
      const shouldExit = await confirm("Are you sure you want to exit Pixelgrab?", {
        title: "Exit Pixelgrab",
        kind: "warning",
        okLabel: "Exit",
        cancelLabel: "Cancel",
      });
      if (shouldExit) await invoke("exit_app");
    } catch (error) {
      this.error.set(String(error));
    } finally {
      this.exitPromptOpen = false;
    }
  }

  async capture(): Promise<void> {
    this.error.set("");
    try {
      const screens = await invoke<ScreenCapture[]>("capture_all_screens");
      if (screens.length === 0) {
        this.error.set("No displays were found.");
        return;
      }
      const screen = screens.find((item) => item.isPrimary) ?? screens[0];
      await invoke("create_overlay_window", { screenId: screen.id });
    } catch (error) {
      this.error.set(String(error));
    }
  }
}
