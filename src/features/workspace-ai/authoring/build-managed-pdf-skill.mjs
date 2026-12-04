import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { link, mkdtemp, readFile, realpath, readdir, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { inflateSync } from "node:zlib"

const authoring = dirname(fileURLToPath(import.meta.url))
const project = resolve(authoring, "../../../..")
const require = createRequire(import.meta.url)
const esbuild = createRequire(require.resolve("vite"))("esbuild")
const JSZip = require("jszip")
const folder = join(authoring, "coach-house-document-pdf")
const recipe = JSON.parse(await readFile(join(folder, "recipe.json"), "utf8"))
const destination = process.argv[2]
assert.ok(process.argv.length === 3 && destination?.endsWith(".zip"), "Supply a new output ZIP path.")
assert.equal(esbuild.version, recipe.build.esbuild)
assert.equal(JSZip.version, recipe.build.jszip)
const sha = bytes => createHash("sha256").update(bytes).digest("hex")
const assets = new Map([["SKILL.md", await readFile(join(folder, "SKILL.md"))]])
const libraries = new Map()
const lock = await readFile(join(project, "pnpm-lock.yaml"), "utf8")
const lockPackages = lock.split(/^packages:$/m)[1].split(/^snapshots:$/m)[0].split("\n")
function packageRoot(entry) {
  let dir = dirname(entry)
  while (dir !== dirname(dir)) {
    try {
      const pkg = require(join(dir, "package.json"))
      if (pkg.name && pkg.version) return dir
    } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error }
    dir = dirname(dir)
  }
  throw new Error("Installed package manifest unavailable.")
}
async function visit(name, resolver) {
  const dir = packageRoot(await realpath(resolver.resolve(name)))
  if (libraries.has(name)) { assert.equal(libraries.get(name).dir, dir); return }
  const expected = recipe.packages.find(pkg => pkg.name === name)
  assert.ok(expected, "Unreviewed package: " + name)
  const pkg = require(join(dir, "package.json"))
  assert.deepEqual([pkg.name, pkg.version, pkg.license], [name, expected.version, expected.declaredLicense])
  const key = name + "@" + pkg.version
  const idx = lockPackages.findIndex(line => [key + ":", "'" + key + "':"].includes(line.trim()))
  assert.ok(idx >= 0 && lockPackages[idx+1].includes("integrity: " + expected.lockIntegrity + "}"), "Lock changed for " + name)
  libraries.set(name, { dir, sources: [] })
  for (const [file, hash] of Object.entries(expected.noticeFileSha256)) {
    const raw = await readFile(join(dir, file))
    assert.equal(sha(raw), hash, "Package notice changed: " + name + "/" + file)
    // pako's Zlib terms live in the original codec source header.
    let notice = raw
    if (file.endsWith(".js")) notice = raw.toString().split(/\n(?=var |function )/)[0]
    if (name === "@pdf-lib/standard-fonts" && file === "README.md") {
      const start = raw.indexOf("## Original Repo's License")
      assert.ok(start >= 0)
      notice = raw.subarray(start)
    }
    assets.set("licenses/" + name + "/" + file.replace(/\.js$/, ".notice.txt"), notice)
  }
  for (const dep of Object.keys(pkg.dependencies || {})) await visit(dep, createRequire(join(dir, "package.json")))
}
await visit("pdf-lib", require)
assert.equal(libraries.size, recipe.packages.length)
const metricsDir = join(libraries.get("@pdf-lib/standard-fonts").dir, "lib")
const metrics = []
for (const file of (await readdir(metricsDir)).filter(f => f.endsWith(".compressed.json") && f !== "all-encodings.compressed.json").sort()) {
  const packed = JSON.parse(await readFile(join(metricsDir, file), "utf8"))
  const font = JSON.parse(inflateSync(Buffer.from(packed, "base64")))
  assert.equal(typeof font.Notice, "string")
  metrics.push(font.FontName + "\n" + font.Notice)
}
assets.set("licenses/font-metrics.txt", metrics.join("\n\n") + "\n")
const { outputFiles, metafile } = await esbuild.build({
  absWorkingDir: project, entryPoints: [join(folder, "render.ts")], bundle: true,
  platform: "node", target: "node20", format: "cjs", legalComments: "eof",
  minify: true, write: false, metafile: true, logLevel: "silent",
})
const externals = Object.values(metafile.outputs).flatMap(o => o.imports.map(i => i.path))
for (const external of externals) assert.ok(["node:fs/promises", "node:path", "node:crypto"].includes(external), external)
const appInputs = new Set([join(folder, "render.ts"), join(project, "src/features/workspace-ai/server/managed-pdf-text.ts")])
for (const key of Object.keys(metafile.inputs)) {
  const filename = await realpath(resolve(project, key))
  if (appInputs.delete(filename)) continue
  const lib = [...libraries.values()].find(p => filename.startsWith(p.dir + "/"))
  assert.ok(lib, "Unreviewed build input: " + filename)
  lib.sources.push(relative(lib.dir, filename) + ":" + sha(await readFile(filename)))
}
assert.equal(appInputs.size, 0)
for (const [name, lib] of libraries) {
  assert.ok(lib.sources.length, "Missing reviewed dependency: " + name)
  assert.equal(sha(lib.sources.sort().join("\n")), recipe.packages.find(p => p.name === name).bundledSourceSha256, "Bundled source changed for " + name)
}
assets.set("scripts/render.cjs", outputFiles[0].contents)
assets.set("recipe.json", JSON.stringify({ ...recipe, files: Object.fromEntries([...assets].map(([name, data]) => [name, sha(data)])) }, null, 2) + "\n")
const zip = new JSZip()
for (const name of [...assets.keys()].sort()) {
  zip.file(recipe.name + "/" + name, assets.get(name), { date: new Date("1980-01-01T00:00:00Z"), createFolders: false })
}
const bytes = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 } })
const temp = await mkdtemp(join(dirname(resolve(destination)), ".coach-house-skill-"))
try {
  const archive = join(temp, "skill.zip")
  await writeFile(archive, bytes, { flag: "wx" })
  await link(archive, resolve(destination))
} finally {
  await rm(temp, { recursive: true, force: true })
}
process.stdout.write(sha(bytes) + "  " + destination + "\n")
