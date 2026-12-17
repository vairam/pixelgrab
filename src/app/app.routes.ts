import { Routes } from "@angular/router";
import { CaptureHomeComponent } from "./capture-home.component";
import { EditorComponent } from "./editor.component";
import { OverlayComponent } from "./overlay.component";

export const routes: Routes = [
  { path: "", component: CaptureHomeComponent },
  { path: "overlay/:screenId", component: OverlayComponent },
  { path: "editor", component: EditorComponent },
  { path: "**", redirectTo: "" },
];
