// The app's single pdf.js: the modern build, with its minified worker in a real Worker. scoredit's
// legacy-build imports are aliased here (vite.config), so it finds workerSrc set and skips its own worker.
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export * from "pdfjs-dist";
