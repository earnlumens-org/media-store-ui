#!/usr/bin/env node

import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

function parseArgs(argv) {
  const args = {
    localesDir: null,
    reference: 'en.json',
    json: false,
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]

    if (arg === '--locales-dir') {
      args.localesDir = argv[i + 1]
      i += 1
      continue
    }

    if (arg === '--reference') {
      args.reference = argv[i + 1]
      i += 1
      continue
    }

    if (arg === '--json') {
      args.json = true
      continue
    }

    if (arg === '--help' || arg === '-h') {
      return { ...args, help: true }
    }

    throw new Error(`Unknown argument: ${arg}`)
  }

  return args
}

function countLines(text) {
  if (text.length === 0) return 0
  return text.split(/\r\n|\r|\n/).length
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function flattenKeys(value, prefix = '', out = new Set()) {
  if (!isPlainObject(value)) return out

  for (const [key, child] of Object.entries(value)) {
    const nextPrefix = prefix ? `${prefix}.${key}` : key

    if (isPlainObject(child)) {
      flattenKeys(child, nextPrefix, out)
      continue
    }

    out.add(nextPrefix)
  }

  return out
}

function sortedArray(setOrArray) {
  return [...setOrArray].sort((a, b) => a.localeCompare(b))
}

async function main() {
  const __filename = fileURLToPath(import.meta.url)
  const __dirname = path.dirname(__filename)

  const args = parseArgs(process.argv.slice(2))

  if (args.help) {
    // eslint-disable-next-line no-console
    console.log(`Usage: node scripts/i18n-check-locales.mjs [options]\n\nOptions:\n  --locales-dir <path>   Locales directory (default: src/locales)\n  --reference <file>     Reference locale file (default: en.json)\n  --json                 Output as JSON (machine readable)\n  -h, --help             Show help\n`)
    process.exit(0)
  }

  const projectRoot = path.resolve(__dirname, '..')
  const localesDir = args.localesDir
    ? path.resolve(process.cwd(), args.localesDir)
    : path.join(projectRoot, 'src', 'locales')

  const dirEntries = await fs.readdir(localesDir, { withFileTypes: true })
  const localeFiles = dirEntries
    .filter((e) => e.isFile() && e.name.endsWith('.json'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b))

  if (localeFiles.length === 0) {
    throw new Error(`No locale JSON files found in: ${localesDir}`)
  }

  if (!localeFiles.includes(args.reference)) {
    throw new Error(
      `Reference locale file not found: ${path.join(localesDir, args.reference)}`,
    )
  }

  const referencePath = path.join(localesDir, args.reference)
  const referenceText = await fs.readFile(referencePath, 'utf8')
  const referenceLines = countLines(referenceText)

  let referenceJson
  try {
    referenceJson = JSON.parse(referenceText)
  } catch (err) {
    throw new Error(
      `Invalid JSON in reference locale (${args.reference}): ${err?.message ?? String(err)}`,
    )
  }

  const referenceKeys = flattenKeys(referenceJson)

  const result = {
    ok: true,
    localesDir,
    reference: args.reference,
    expected: {
      lines: referenceLines,
      keysCount: referenceKeys.size,
    },
    files: {},
    lineMismatches: [],
    keyMismatches: [],
  }

  for (const filename of localeFiles) {
    const filePath = path.join(localesDir, filename)
    const text = await fs.readFile(filePath, 'utf8')
    const lines = countLines(text)

    let json
    try {
      json = JSON.parse(text)
    } catch (err) {
      result.ok = false
      result.files[filename] = {
        ok: false,
        lines,
        parseError: err?.message ?? String(err),
      }
      continue
    }

    const keys = flattenKeys(json)

    const missing = []
    for (const key of referenceKeys) {
      if (!keys.has(key)) missing.push(key)
    }

    const extra = []
    for (const key of keys) {
      if (!referenceKeys.has(key)) extra.push(key)
    }

    const lineOk = lines === referenceLines
    const keysOk = missing.length === 0 && extra.length === 0
    const ok = lineOk && keysOk

    result.files[filename] = {
      ok,
      lines,
      keysCount: keys.size,
      lineOk,
      keysOk,
      missing: sortedArray(missing),
      extra: sortedArray(extra),
    }

    if (!lineOk) {
      result.ok = false
      result.lineMismatches.push({
        file: filename,
        expected: referenceLines,
        actual: lines,
      })
    }

    if (!keysOk) {
      result.ok = false
      result.keyMismatches.push({
        file: filename,
        missing: sortedArray(missing),
        extra: sortedArray(extra),
      })
    }
  }

  if (args.json) {
    // eslint-disable-next-line no-console
    console.log(JSON.stringify(result, null, 2))
  } else {
    if (result.ok) {
      // eslint-disable-next-line no-console
      console.log(
        `OK: ${localeFiles.length} locale files match ${args.reference} (lines=${referenceLines}, keys=${referenceKeys.size}).`,
      )
    } else {
      // eslint-disable-next-line no-console
      console.log(
        `FAIL: locale files differ from ${args.reference} (lines=${referenceLines}, keys=${referenceKeys.size}).`,
      )

      if (result.lineMismatches.length > 0) {
        // eslint-disable-next-line no-console
        console.log('\nLine count mismatches:')
        for (const mismatch of result.lineMismatches) {
          // eslint-disable-next-line no-console
          console.log(
            `- ${mismatch.file}: expected ${mismatch.expected}, got ${mismatch.actual}`,
          )
        }
      }

      if (result.keyMismatches.length > 0) {
        // eslint-disable-next-line no-console
        console.log('\nKey mismatches:')
        for (const mismatch of result.keyMismatches) {
          // eslint-disable-next-line no-console
          console.log(`- ${mismatch.file}`)
          if (mismatch.missing.length > 0) {
            // eslint-disable-next-line no-console
            console.log(`  missing (${mismatch.missing.length}): ${mismatch.missing.join(', ')}`)
          }
          if (mismatch.extra.length > 0) {
            // eslint-disable-next-line no-console
            console.log(`  extra (${mismatch.extra.length}): ${mismatch.extra.join(', ')}`)
          }
        }
      }

      // Show parse errors at the end (if any)
      const parseErrors = Object.entries(result.files)
        .filter(([, info]) => Boolean(info.parseError))
        .map(([file, info]) => ({ file, error: info.parseError }))

      if (parseErrors.length > 0) {
        // eslint-disable-next-line no-console
        console.log('\nJSON parse errors:')
        for (const pe of parseErrors) {
          // eslint-disable-next-line no-console
          console.log(`- ${pe.file}: ${pe.error}`)
        }
      }
    }
  }

  process.exit(result.ok ? 0 : 1)
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err?.message ?? err)
  process.exit(1)
})
