// scoredit imports pdf.js's worker module only when no workerSrc is set, and src/vendor/pdfjs.ts
// always sets one, so this stand-in keeps the unused 1.2 MB legacy worker out of the build.
export const WorkerMessageHandler = undefined;
