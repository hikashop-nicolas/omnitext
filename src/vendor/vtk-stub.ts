// geojs requires vtk.js in a try/catch for its optional 3D renderer, which geoedit never uses.
// Throwing here reads as "not installed", so the 2 MB toolkit stays out of the bundle.
throw new Error("vtk.js is not bundled");
