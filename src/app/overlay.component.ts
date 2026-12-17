import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  ViewChild,
  signal,
} from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { CaptureSessionService } from "./capture-session.service";
import { ScreenCapture } from "./capture.types";

interface Point {
  x: number;
  y: number;
}

@Component({
  selector: "app-overlay",
  standalone: true,
  template: `
    <main class="overlay">
      <canvas
        #screenCanvas
        class="screen-canvas"
        (pointerdown)="pointerDown($event)"
        (pointermove)="pointerMove($event)"
        (pointerup)="pointerUp($event)"
        (pointercancel)="pointerUp($event)"
      ></canvas>
      <div class="hint">Drag to select an area <kbd>Esc</kbd> Cancel <kbd>↵</kbd> Edit</div>
      @if (selection()) {
        <div class="selection-size" [style.left.px]="tooltipPosition().x" [style.top.px]="tooltipPosition().y">
          {{ selectionSize() }}
        </div>
        <div class="selection-actions">
          <button type="button" class="button secondary" (click)="cancel()">Cancel</button>
          <button type="button" class="button primary" (click)="finish()">Open editor <span>↵</span></button>
        </div>
      }
      @if (error()) {
        <div class="error-toast" role="alert">{{ error() }}</div>
      }
    </main>
  `,
  styles: [`
    :host, .overlay { position: fixed; inset: 0; display: block; width: 100%; height: 100%; overflow: hidden; }
    .overlay { cursor: crosshair; background: #000; }
    .screen-canvas { display: block; width: 100%; height: 100%; touch-action: none; }
    .hint { position: fixed; top: 24px; left: 50%; display: flex; align-items: center; gap: 10px; transform: translateX(-50%); padding: 10px 14px; border: 1px solid #ffffff24; border-radius: 12px; background: #17181bd9; color: #e9e9eb; font-size: 12px; backdrop-filter: blur(14px); pointer-events: none; white-space: nowrap; }
    kbd { padding: 3px 6px; border: 1px solid #ffffff28; border-radius: 5px; background: #ffffff10; color: #c9cbd0; font: inherit; }
    .selection-size { position: fixed; padding: 5px 8px; border-radius: 6px; background: #151619e8; color: white; font: 12px ui-monospace, monospace; pointer-events: none; }
    .selection-actions { position: fixed; bottom: 28px; left: 50%; display: flex; gap: 8px; transform: translateX(-50%); padding: 7px; border: 1px solid #ffffff24; border-radius: 15px; background: #17181be8; box-shadow: 0 12px 40px #0008; backdrop-filter: blur(14px); }
    .button { border: 0; border-radius: 10px; padding: 10px 14px; cursor: pointer; font-size: 12px; font-weight: 700; }
    .secondary { background: transparent; color: #e2e2e5; }
    .secondary:hover { background: #ffffff12; }
    .primary { background: #d7ff70; color: #161a0e; }
    .primary span { margin-left: 9px; opacity: .7; }
    .error-toast { position: fixed; bottom: 28px; left: 50%; transform: translateX(-50%); padding: 12px 16px; border-radius: 10px; background: #551d24; color: #ffd5d8; font-size: 13px; }
  `],
})
export class OverlayComponent implements AfterViewInit, OnDestroy {
  @ViewChild("screenCanvas", { static: true }) private canvasRef!: ElementRef<HTMLCanvasElement>;
  readonly selection = signal(false);
  readonly selectionSize = signal("0 × 0");
  readonly tooltipPosition = signal<Point>({ x: 0, y: 0 });
  readonly error = signal("");

  private image = new Image();
  private screen?: ScreenCapture;
  private start: Point = { x: 0, y: 0 };
  private end: Point = { x: 0, y: 0 };
  private lastPointer: Point = { x: 0, y: 0 };
  private dragging = false;
  private spaceDown = false;
  private resizeObserver?: ResizeObserver;

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly session: CaptureSessionService,
  ) {}

  async ngAfterViewInit(): Promise<void> {
    const screenId = Number(this.route.snapshot.paramMap.get("screenId"));
    if (!Number.isInteger(screenId)) {
      this.error.set("Invalid display selection.");
      return;
    }
    try {
      this.screen = await invoke<ScreenCapture>("get_screen_capture", { screenId });
      this.image.onload = () => {
        const canvas = this.canvasRef.nativeElement;
        canvas.width = this.image.naturalWidth;
        canvas.height = this.image.naturalHeight;
        this.redraw();
      };
      this.image.onerror = () => this.error.set("The frozen display image could not be decoded.");
      this.image.src = `data:image/png;base64,${this.screen.imageBase64}`;
      this.resizeObserver = new ResizeObserver(() => this.redraw());
      this.resizeObserver.observe(this.canvasRef.nativeElement);
    } catch (error) {
      this.error.set(String(error));
    }
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
  }

  @HostListener("window:keydown", ["$event"])
  keyDown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      void this.cancel();
    } else if (event.key === "Enter" && this.selection()) {
      event.preventDefault();
      void this.finish();
    } else if (event.code === "Space" && this.dragging) {
      event.preventDefault();
      this.spaceDown = true;
    }
  }

  @HostListener("window:keyup", ["$event"])
  keyUp(event: KeyboardEvent): void {
    if (event.code === "Space") this.spaceDown = false;
  }

  pointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    const point = this.pointFromEvent(event);
    this.canvasRef.nativeElement.setPointerCapture(event.pointerId);
    this.start = point;
    this.end = point;
    this.lastPointer = point;
    this.dragging = true;
    this.selection.set(true);
    this.redraw();
  }

  pointerMove(event: PointerEvent): void {
    if (!this.dragging) return;
    const point = this.pointFromEvent(event);
    if (this.spaceDown) {
      const dx = point.x - this.lastPointer.x;
      const dy = point.y - this.lastPointer.y;
      this.start = { x: this.start.x + dx, y: this.start.y + dy };
      this.end = { x: this.end.x + dx, y: this.end.y + dy };
    } else {
      this.end = point;
    }
    this.lastPointer = point;
    this.redraw();
  }

  pointerUp(event: PointerEvent): void {
    if (!this.dragging) return;
    this.end = this.pointFromEvent(event);
    this.dragging = false;
    this.spaceDown = false;
    this.redraw();
  }

  async finish(): Promise<void> {
    if (!this.screen || !this.selection()) return;
    const canvas = this.canvasRef.nativeElement;
    const rect = this.normalizedSelection();
    const scaleX = canvas.width / canvas.clientWidth;
    const scaleY = canvas.height / canvas.clientHeight;
    const crop = {
      x: Math.max(0, Math.floor(rect.x * scaleX)),
      y: Math.max(0, Math.floor(rect.y * scaleY)),
      width: Math.min(canvas.width, Math.ceil((rect.x + rect.width) * scaleX)) - Math.max(0, Math.floor(rect.x * scaleX)),
      height: Math.min(canvas.height, Math.ceil((rect.y + rect.height) * scaleY)) - Math.max(0, Math.floor(rect.y * scaleY)),
    };
    if (crop.width < 1 || crop.height < 1) {
      this.error.set("The selected area is too small.");
      return;
    }

    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = crop.width;
    cropCanvas.height = crop.height;
    cropCanvas.getContext("2d")?.drawImage(
      this.image,
      crop.x, crop.y, crop.width, crop.height,
      0, 0, crop.width, crop.height,
    );
    this.session.imageData.set(cropCanvas.toDataURL("image/png"));
    this.error.set("");

    try {
      const outputPath = await save({
        defaultPath: "Screenshot.png",
        filters: [{ name: "PNG image", extensions: ["png"] }],
      });
      if (outputPath) {
        await invoke("crop_and_save", {
          screenId: this.screen.id,
          ...crop,
          outputPath,
          format: "png",
        });
      }
      await this.router.navigateByUrl("/editor");
    } catch (error) {
      this.error.set(String(error));
    }
  }

  async cancel(): Promise<void> {
    try {
      await invoke("close_capture_window");
    } catch (error) {
      this.error.set(String(error));
    }
  }

  private pointFromEvent(event: PointerEvent): Point {
    const rect = this.canvasRef.nativeElement.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(rect.width, event.clientX - rect.left)),
      y: Math.max(0, Math.min(rect.height, event.clientY - rect.top)),
    };
  }

  private normalizedSelection(): { x: number; y: number; width: number; height: number } {
    const x = Math.min(this.start.x, this.end.x);
    const y = Math.min(this.start.y, this.end.y);
    return {
      x,
      y,
      width: Math.abs(this.end.x - this.start.x),
      height: Math.abs(this.end.y - this.start.y),
    };
  }

  private redraw(): void {
    const canvas = this.canvasRef?.nativeElement;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !this.image.complete || !this.image.naturalWidth) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(this.image, 0, 0, canvas.width, canvas.height);
    context.fillStyle = "rgba(0, 0, 0, 0.35)";
    context.fillRect(0, 0, canvas.width, canvas.height);

    if (!this.selection()) return;
    const scaleX = canvas.width / canvas.clientWidth;
    const scaleY = canvas.height / canvas.clientHeight;
    const rect = this.normalizedSelection();
    const x = Math.floor(rect.x * scaleX);
    const y = Math.floor(rect.y * scaleY);
    const width = Math.ceil(rect.width * scaleX);
    const height = Math.ceil(rect.height * scaleY);
    context.drawImage(this.image, x, y, width, height, x, y, width, height);
    context.strokeStyle = "#d7ff70";
    context.lineWidth = Math.max(1, scaleX);
    context.strokeRect(x + .5, y + .5, width, height);

    this.selectionSize.set(`${width} × ${height}`);
    this.tooltipPosition.set({
      x: Math.min(rect.x, canvas.clientWidth - 80),
      y: Math.max(8, rect.y - 30),
    });
  }
}
