// Where the files in public/ are. The game may live at the root of a site or in a folder of one, as on GitHub Pages.
/** path: without a leading slash, such as 'data/bay.bin'. */
export const asset = (path: string): string => ((import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/') + path;
