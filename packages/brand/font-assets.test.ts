import { expect, test } from 'bun:test'

const typography = new URL('./creata.css', import.meta.url)

for (const [family, original] of [['Inter', 'inter-variable.ttf'], ['Archivo', 'archivo-variable.ttf']] as const) {
  test(`${family} serves a compressed variable font instead of the source TTF`, async () => {
    const css = await Bun.file(typography).text()
    const faces = [...css.matchAll(/@font-face\s*\{([^}]+)\}/g)]
    const face = faces.find(match => new RegExp(`font-family:\\s*${family}\\s*;`).test(match[1]))
    expect(face).toBeDefined()
    const source = face![1].match(/src:\s*url\(['"]?([^'")]+)['"]?\)\s*format\(['"]?([^'")]+)['"]?\)/)
    expect(source).not.toBeNull()
    const font = Bun.file(new URL(source![1], typography))
    const raw = await font.arrayBuffer()
    // Read the served binary, rather than trusting the filename or format hint.
    expect(String.fromCharCode(...new Uint8Array(raw, 0, 4))).toBe('wOF2')
    expect(source![2]).toBe('woff2')
    expect(new DataView(raw).getUint32(8)).toBe(font.size)
    expect(font.size).toBeLessThan(Bun.file(new URL('./assets/' + original, typography)).size)
  })
}
