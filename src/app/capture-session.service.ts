import { Injectable, signal } from "@angular/core";

@Injectable({ providedIn: "root" })
export class CaptureSessionService {
  readonly imageData = signal<string | null>(null);

  clear(): void {
    this.imageData.set(null);
  }
}
