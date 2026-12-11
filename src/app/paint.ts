/** Let the browser paint the progress message before a long computation. */
export const paint = () => new Promise((r) => setTimeout(r, 30));
