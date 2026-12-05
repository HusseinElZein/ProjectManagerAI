/**
 * `structuredClone` is a global in Node 17+ and all supported browsers. This
 * package compiles against a pure ECMAScript lib (no DOM or Node types), so
 * the global is declared here.
 */
declare function structuredClone<T>(value: T): T;
