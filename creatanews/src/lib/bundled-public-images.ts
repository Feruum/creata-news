// Versioned artwork committed under public/images/home. These references are
// public independently of article, launch, and newspaper publication state.
// Do NOT add /media, /news/photos, /newspaper/issues, demo-media or other
// revision-controlled paths here. Next's cached derivatives cannot be revoked
// reliably when a draft or publication changes.
const paths = [
  '/images/home/creata-human-hero-v1.png',
  '/images/home/creata-maker-v1.png',
  '/images/home/stories/demo-project-v1.png',
  '/images/home/stories/hong-kong-fintech-v2.jpg',
  '/images/home/stories/kenya-ai-v1.jpg',
  '/images/home/stories/opin-summit-v1.jpg',
  '/images/home/stories/tokyo-humanoids-v1.jpg',
  '/images/home/stories/ucode-v1.jpg',
] as const

const bundledPaths = new Set<string>(paths)
export function isBundledPublicImage(src: string|undefined): boolean {
  return src!==undefined&&bundledPaths.has(src)
}
export const bundledImageLocalPatterns=paths.map(pathname=>({pathname,search:''}))
