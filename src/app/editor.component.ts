import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  ViewChild,
  signal,
} from "@angular/core";
import { Router } from "@angular/router";
import { save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import { CaptureSessionService } from "./capture-session.service";

type Tool = "pen" | "rectangle" | "ellipse" | "arrow" | "highlighter" | "text" | "pixelate" | "blur" | "crop";

interface Point {
  x: number;
  y: number;
}

interface Annotation {
  tool: Tool;
  start: Point;
  end: Point;
  points: Point[];
  color: string;
  size: number;
  text?: string;
}

@Component({
  selector: "app-editor",
  standalone: true,
  template: `
    <main class="editor-shell">
      <header class="toolbar">
        <button class="brand" type="button" (click)="back()" aria-label="Back to capture">
          <span class="brand-mark">P</span><span>pixelgrab</span>
        </button>
        <div class="separator"></div>
        <div class="tool-group" aria-label="Annotation tools">
          @for (tool of tools; track tool.id) {
            <button
              type="button"
              class="tool-button"
              [class.active]="activeTool() === tool.id"
              [title]="tool.name"
              [attr.aria-label]="tool.name"
              (click)="selectTool(tool.id, tool.name)"
            >{{ tool.icon }}</button>
          }
        </div>
        <div class="separator"></div>
        <label class="color-picker" title="Stroke color">
          <span [style.background]="color()"></span>
          <input type="color" [value]="color()" (input)="setColor($event)" aria-label="Stroke color" />
        </label>
        <input class="thickness" type="range" min="1" max="18" [value]="thickness()" (input)="setThickness($event)" aria-label="Stroke thickness" />
        <div class="separator"></div>
        <button class="tool-button" type="button" title="Undo" aria-label="Undo" [disabled]="!canUndo()" (click)="undo()">↶</button>
        <button class="tool-button" type="button" title="Redo" aria-label="Redo" [disabled]="!canRedo()" (click)="redo()">↷</button>
        <div class="toolbar-spacer"></div>
        <button class="action-button quiet" type="button" (click)="copy()">Copy</button>
        <button class="action-button save" type="button" (click)="saveAs()">Save As <span>⌘S</span></button>
      </header>

      <section class="workspace">
        @if (imageReady()) {
          <canvas
            #editorCanvas
            class="editor-canvas"
            (pointerdown)="pointerDown($event)"
            (pointermove)="pointerMove($event)"
            (pointerup)="pointerUp($event)"
            (pointercancel)="pointerUp($event)"
          ></canvas>
        } @else {
          <div class="empty-state">
            <div class="empty-icon">⌗</div>
            <h1>No capture to edit</h1>
            <p>Take a screenshot to start annotating.</p>
            <button class="action-button save" type="button" (click)="back()">Back to Pixelgrab</button>
          </div>
        }
      </section>
      <footer class="statusbar">
        <span>{{ activeToolName() }}</span>
        <span class="status-center">Annotations are non-destructive until you save</span>
        <span>{{ imageDimensions() }}</span>
      </footer>
      @if (message()) {
        <div class="toast" role="status">{{ message() }}</div>
      }
    </main>
  `,
  styles: [`
    :host { display: block; width: 100%; height: 100%; }
    .editor-shell { display: flex; width: 100%; height: 100vh; flex-direction: column; background: #101113; }
    .toolbar { z-index: 1; display: flex; height: 62px; flex: 0 0 62px; align-items: center; gap: 7px; padding: 0 16px; border-bottom: 1px solid #2d2e32; background: #191a1d; box-shadow: 0 4px 20px #0003; }
    .brand { display: flex; align-items: center; gap: 9px; margin-right: 7px; border: 0; background: transparent; color: #f2f2f3; cursor: pointer; font-size: 13px; font-weight: 700; }
    .brand-mark { display: grid; width: 27px; height: 27px; place-items: center; border-radius: 9px; background: #d7ff70; color: #14170e; font-weight: 900; }
    .separator { width: 1px; height: 25px; margin: 0 5px; background: #37383c; }
    .tool-group { display: flex; gap: 3px; }
    .tool-button { display: grid; width: 34px; height: 34px; place-items: center; border: 0; border-radius: 8px; background: transparent; color: #c4c5c8; cursor: pointer; font-size: 18px; }
    .tool-button:hover:not(:disabled), .tool-button.active { background: #34372d; color: #d7ff70; }
    .tool-button:disabled { opacity: .35; cursor: default; }
    .color-picker { position: relative; display: grid; width: 30px; height: 30px; place-items: center; cursor: pointer; }
    .color-picker span { width: 17px; height: 17px; border: 2px solid #fff; border-radius: 50%; pointer-events: none; }
    .color-picker input { position: absolute; width: 30px; height: 30px; opacity: 0; cursor: pointer; }
    .thickness { width: 70px; accent-color: #d7ff70; }
    .toolbar-spacer { flex: 1; }
    .action-button { border: 0; border-radius: 9px; padding: 9px 13px; cursor: pointer; font-size: 12px; font-weight: 700; }
    .quiet { background: #2a2b2f; color: #e2e2e5; }
    .quiet:hover { background: #393a3f; }
    .save { background: #d7ff70; color: #161a0e; }
    .save:hover { background: #e2ff9c; }
    .save span { margin-left: 8px; font-size: 10px; opacity: .65; }
    .workspace { position: relative; display: grid; min-height: 0; flex: 1; place-items: center; overflow: auto; padding: 28px; background-image: radial-gradient(#292a2e 1px, transparent 1px); background-size: 18px 18px; }
    .editor-canvas { max-width: min(94vw, 1500px); max-height: calc(100vh - 150px); background: white; box-shadow: 0 12px 50px #0009; touch-action: none; cursor: crosshair; }
    .empty-state { text-align: center; }
    .empty-icon { display: grid; width: 62px; height: 62px; margin: 0 auto 20px; place-items: center; border: 1px solid #3a3b3f; border-radius: 20px; color: #d7ff70; font-size: 32px; }
    .empty-state h1 { margin: 0; font-size: 21px; }
    .empty-state p { margin: 8px 0 23px; color: #929398; font-size: 13px; }
    .statusbar { display: flex; height: 31px; flex: 0 0 31px; align-items: center; justify-content: space-between; padding: 0 15px; border-top: 1px solid #2d2e32; color: #85868b; font-size: 10px; }
    .status-center { color: #65666b; }
    .toast { position: fixed; right: 20px; bottom: 50px; padding: 11px 15px; border: 1px solid #3f4b27; border-radius: 9px; background: #22271a; color: #ddf5a6; font-size: 12px; }
    @media (max-width: 900px) { .brand { font-size: 0; } .toolbar { gap: 3px; padding: 0 8px; } .thickness { width: 48px; } .tool-button { width: 29px; } .status-center { display: none; } }
  `],
})
export class EditorComponent implements AfterViewInit, OnDestroy {
  @ViewChild("editorCanvas") private canvasRef?: ElementRef<HTMLCanvasElement>;
  readonly tools: { id: Tool; icon: string; name: string }[] = [
    { id: "pen", icon: "✎", name: "Freehand pen" },
    { id: "rectangle", icon: "▱", name: "Rectangle" },
    { id: "ellipse", icon: "◯", name: "Ellipse" },
    { id: "arrow", icon: "↗", name: "Arrow" },
    { id: "highlighter", icon: "▰", name: "Highlighter" },
    { id: "text", icon: "T", name: "Text callout" },
    { id: "pixelate", icon: "▦", name: "Pixelate redaction" },
    { id: "blur", icon: "◌", name: "Blur redaction" },
    { id: "crop", icon: "⌗", name: "Crop" },
  ];
  readonly activeTool = signal<Tool>("pen");
  readonly color = signal("#ff4d6d");
  readonly thickness = signal(4);
  readonly message = signal("");
  readonly imageReady = signal(false);
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);
  readonly imageDimensions = signal("");
  readonly activeToolName = signal("Freehand pen");

  private image = new Image();
  private baseImage = "";
  private annotations: Annotation[] = [];
  private past: Annotation[][] = [];
  private future: Annotation[][] = [];
  private draft?: Annotation;
  private resizeObserver?: ResizeObserver;

  constructor(
    private readonly session: CaptureSessionService,
    private readonly router: Router,
  ) {
    this.activeToolName.set("Freehand pen");
  }

  ngAfterViewInit(): void {
    const data = this.session.imageData();
    if (!data) return;
    this.baseImage = data;
    this.image.onload = () => {
      this.imageReady.set(true);
      this.imageDimensions.set(`${this.image.naturalWidth} × ${this.image.naturalHeight}`);
      setTimeout(() => {
        if (this.canvasRef) {
          this.canvasRef.nativeElement.width = this.image.naturalWidth;
          this.canvasRef.nativeElement.height = this.image.naturalHeight;
          this.resizeObserver = new ResizeObserver(() => this.redraw());
          this.resizeObserver.observe(this.canvasRef.nativeElement);
          this.redraw();
        }
      });
    };
    this.image.onerror = () => this.message.set("Could not load the captured image.");
    this.image.src = data;
  }

  @HostListener("window:keydown", ["$event"])
  keyDown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) this.redo();
      else this.undo();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void this.saveAs();
    }
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
  }

  setColor(event: Event): void {
    this.color.set((event.target as HTMLInputElement).value);
  }

  setThickness(event: Event): void {
    this.thickness.set(Number((event.target as HTMLInputElement).value));
  }

  selectTool(tool: Tool, name: string): void {
    this.activeTool.set(tool);
    this.activeToolName.set(name);
  }

  pointerDown(event: PointerEvent): void {
    if (!this.canvasRef || event.button !== 0) return;
    const point = this.pointFromEvent(event);
    this.canvasRef.nativeElement.setPointerCapture(event.pointerId);
    this.draft = {
      tool: this.activeTool(),
      start: point,
      end: point,
      points: [point],
      color: this.color(),
      size: this.thickness() * this.canvasRef.nativeElement.width / this.canvasRef.nativeElement.clientWidth,
    };
    this.redraw();
  }

  pointerMove(event: PointerEvent): void {
    if (!this.draft) return;
    const point = this.pointFromEvent(event);
    this.draft.end = point;
    if (this.draft.tool === "pen" || this.draft.tool === "highlighter") {
      this.draft.points.push(point);
    }
    this.redraw();
  }

  pointerUp(event: PointerEvent): void {
    if (!this.draft) return;
    this.draft.end = this.pointFromEvent(event);
    if (this.draft.tool === "text") {
      const text = window.prompt("Text callout");
      if (text) this.draft.text = text;
      else {
        this.draft = undefined;
        this.redraw();
        return;
      }
    }
    if (this.draft.tool === "crop") {
      this.applyCrop(this.draft);
      this.draft = undefined;
      return;
    }
    this.past.push(this.cloneAnnotations(this.annotations));
    this.future = [];
    this.annotations = [...this.annotations, this.draft];
    this.draft = undefined;
    this.updateHistoryState();
    this.redraw();
  }

  undo(): void {
    const previous = this.past.pop();
    if (!previous) return;
    this.future.push(this.cloneAnnotations(this.annotations));
    this.annotations = previous;
    this.updateHistoryState();
    this.redraw();
  }

  redo(): void {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(this.cloneAnnotations(this.annotations));
    this.annotations = next;
    this.updateHistoryState();
    this.redraw();
  }

  async saveAs(): Promise<void> {
    if (!this.canvasRef) return;
    try {
      const path = await save({
        defaultPath: "Screenshot.png",
        filters: [{ name: "PNG image", extensions: ["png"] }],
      });
      if (!path) return;
      const bytes = this.dataUrlBytes(this.canvasRef.nativeElement.toDataURL("image/png"));
      await writeFile(path, bytes);
      this.message.set("Saved capture.");
      this.clearMessage();
    } catch (error) {
      this.message.set(`Save failed: ${String(error)}`);
    }
  }

  async copy(): Promise<void> {
    if (!this.canvasRef) return;
    try {
      const blob = await new Promise<Blob>((resolve, reject) =>
        this.canvasRef!.nativeElement.toBlob((result) => result ? resolve(result) : reject(new Error("Could not encode capture"))),
      );
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      this.message.set("Copied image to clipboard.");
      this.clearMessage();
    } catch (error) {
      this.message.set(`Copy failed: ${String(error)}`);
    }
  }

  async back(): Promise<void> {
    this.session.clear();
    await this.router.navigateByUrl("/");
  }

  private pointFromEvent(event: PointerEvent): Point {
    const canvas = this.canvasRef!.nativeElement;
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * canvas.width / rect.width,
      y: (event.clientY - rect.top) * canvas.height / rect.height,
    };
  }

  private redraw(): void {
    const canvas = this.canvasRef?.nativeElement;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !this.image.complete || !this.image.naturalWidth) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(this.image, 0, 0, canvas.width, canvas.height);
    for (const annotation of this.annotations) this.drawAnnotation(context, canvas, annotation);
    if (this.draft) this.drawAnnotation(context, canvas, this.draft);
  }

  private drawAnnotation(context: CanvasRenderingContext2D, canvas: HTMLCanvasElement, item: Annotation): void {
    const { start, end } = item;
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const width = Math.max(1, Math.abs(end.x - start.x));
    const height = Math.max(1, Math.abs(end.y - start.y));
    context.save();
    context.lineWidth = item.size;
    context.strokeStyle = item.color;
    context.fillStyle = item.color;
    context.lineCap = "round";
    context.lineJoin = "round";

    if (item.tool === "rectangle" || item.tool === "crop") {
      context.setLineDash(item.tool === "crop" ? [8, 5] : []);
      context.strokeRect(x, y, width, height);
    } else if (item.tool === "ellipse") {
      context.beginPath();
      context.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
      context.stroke();
    } else if (item.tool === "pen" || item.tool === "highlighter") {
      context.globalAlpha = item.tool === "highlighter" ? 0.34 : 1;
      context.lineWidth = item.tool === "highlighter" ? item.size * 3 : item.size;
      context.beginPath();
      context.moveTo(item.points[0]?.x ?? start.x, item.points[0]?.y ?? start.y);
      for (const point of item.points.slice(1)) context.lineTo(point.x, point.y);
      context.stroke();
    } else if (item.tool === "arrow") {
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const head = Math.max(12, item.size * 4);
      context.beginPath();
      context.moveTo(start.x, start.y);
      context.lineTo(end.x, end.y);
      context.lineTo(end.x - head * Math.cos(angle - Math.PI / 6), end.y - head * Math.sin(angle - Math.PI / 6));
      context.moveTo(end.x, end.y);
      context.lineTo(end.x - head * Math.cos(angle + Math.PI / 6), end.y - head * Math.sin(angle + Math.PI / 6));
      context.stroke();
    } else if (item.tool === "text" && item.text) {
      context.font = `600 ${Math.max(18, item.size * 5)}px system-ui`;
      context.fillText(item.text, start.x, start.y);
    } else if (item.tool === "pixelate" || item.tool === "blur") {
      this.redact(context, canvas, item, x, y, width, height);
    }
    context.restore();
  }

  private redact(context: CanvasRenderingContext2D, canvas: HTMLCanvasElement, item: Annotation, x: number, y: number, width: number, height: number): void {
    const left = Math.max(0, Math.floor(x));
    const top = Math.max(0, Math.floor(y));
    const w = Math.min(canvas.width - left, Math.ceil(width));
    const h = Math.min(canvas.height - top, Math.ceil(height));
    if (w < 1 || h < 1) return;
    if (item.tool === "pixelate") {
      const pixels = context.getImageData(left, top, w, h);
      const block = Math.max(8, Math.round(item.size * 3));
      for (let by = 0; by < h; by += block) {
        for (let bx = 0; bx < w; bx += block) {
          const index = (by * w + bx) * 4;
          context.fillStyle = `rgba(${pixels.data[index]},${pixels.data[index + 1]},${pixels.data[index + 2]},1)`;
          context.fillRect(left + bx, top + by, Math.min(block, w - bx), Math.min(block, h - by));
        }
      }
    } else {
      const scratch = document.createElement("canvas");
      scratch.width = w;
      scratch.height = h;
      scratch.getContext("2d")?.putImageData(context.getImageData(left, top, w, h), 0, 0);
      context.filter = `blur(${Math.max(4, item.size * 2)}px)`;
      context.drawImage(scratch, left, top);
      context.filter = "none";
    }
  }

  private applyCrop(item: Annotation): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;
    const x = Math.max(0, Math.floor(Math.min(item.start.x, item.end.x)));
    const y = Math.max(0, Math.floor(Math.min(item.start.y, item.end.y)));
    const width = Math.min(canvas.width - x, Math.ceil(Math.abs(item.end.x - item.start.x)));
    const height = Math.min(canvas.height - y, Math.ceil(Math.abs(item.end.y - item.start.y)));
    if (width < 2 || height < 2) return;
    const cropped = document.createElement("canvas");
    cropped.width = width;
    cropped.height = height;
    cropped.getContext("2d")?.drawImage(canvas, x, y, width, height, 0, 0, width, height);
    this.baseImage = cropped.toDataURL("image/png");
    this.image.onload = () => {
      canvas.width = this.image.naturalWidth;
      canvas.height = this.image.naturalHeight;
      this.annotations = [];
      this.past = [];
      this.future = [];
      this.updateHistoryState();
      this.imageDimensions.set(`${this.image.naturalWidth} × ${this.image.naturalHeight}`);
      this.redraw();
    };
    this.image.src = this.baseImage;
    this.session.imageData.set(this.baseImage);
  }

  private cloneAnnotations(items: Annotation[]): Annotation[] {
    return items.map((item) => ({
      ...item,
      start: { ...item.start },
      end: { ...item.end },
      points: item.points.map((point) => ({ ...point })),
    }));
  }

  private updateHistoryState(): void {
    this.canUndo.set(this.past.length > 0);
    this.canRedo.set(this.future.length > 0);
  }

  private dataUrlBytes(dataUrl: string): Uint8Array {
    const encoded = dataUrl.substring(dataUrl.indexOf(",") + 1);
    const binary = atob(encoded);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  }

  private clearMessage(): void {
    setTimeout(() => this.message.set(""), 2400);
  }
}
