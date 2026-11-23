import "server-only"

export function readAiRequestBody(request: Request, raw: true): Promise<string>
export function readAiRequestBody(request: Request): Promise<unknown>
export async function readAiRequestBody(request: Request, raw = false) {
  const body = (await readAiRequestBytes(request)).toString("utf8")
  return raw ? body : JSON.parse(body) as unknown
}

export async function readAiRequestBytes(request: Request) {
  const limit=12000
  if (Number(request.headers.get("content-length"))>limit) throw new Error("Request is too large.")
  const reader=request.body?.getReader()
  if (!reader) throw new Error("Enter a request.")
  const chunks:Uint8Array[]=[]
  let bytes=0
  try {
    while (true) {
      const {done,value}=await reader.read()
      if(done) break
      bytes+=value.byteLength
      if(bytes>limit) { await reader.cancel(); throw new Error("Request is too large.") }
      chunks.push(value)
    }
    return Buffer.concat(chunks)
  } finally { reader.releaseLock() }
}
