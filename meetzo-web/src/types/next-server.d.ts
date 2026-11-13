// Declaration shim: Next 15 ships runtime at `next/server.js` without
// shipping `next/server.d.ts`, so `moduleResolution: "bundler"` finds the
// JS but not the declarations. The types themselves live at the deep
// package path and are declared there; this re-exports them.
//
// Only the two classes the app uses are re-exported; if a future file needs
// more from "next/server" (e.g. ImageResponse, middleware helpers), add it
// here rather than importing the deep path directly.
declare module "next/server" {
  export { NextRequest } from "next/dist/server/web/spec-extension/request";
  export { NextResponse } from "next/dist/server/web/spec-extension/response";
}

export {};
