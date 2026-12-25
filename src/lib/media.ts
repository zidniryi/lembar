const KINDS = {
  image: /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i,
  video: /\.(mp4|webm|mov|m4v|ogv)$/i,
  audio: /\.(mp3|wav|m4a|ogg|flac|aac)$/i,
};

/** What a link can be embedded as, or undefined for an ordinary file. */
export function extension(src: string): keyof typeof KINDS | undefined {
  const path = src.split(/[?#]/)[0];
  return (Object.keys(KINDS) as (keyof typeof KINDS)[]).find((k) => KINDS[k].test(path));
}
