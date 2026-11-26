const createSeparate = /\b(?:make|create|generate|draft|build|produce|start|give me|show me|want|need)\s+(?:(?:me|us|an?|the|my|our|brand)\s+)*(?:new|another|separate|different|second|additional)\s+(?:[\w-]+\s+){0,3}(?:budget|table|sheet|spreadsheet|worksheet|tracker|copy|version|one)\b|\b(?:duplicate|copy)\s+(?:this|that|the|my|our|it)\b/i
const copyExisting = /\b(?:make|create|generate|draft|give me)\s+(?:me\s+)?(?:an?\s+)?copy\b|^\s*(?:please\s+)?(?:another|separate)\s+(?:program\s+)?(?:budget|table|tracker|sheet|copy|one)\b/i
const negativeCopy = /\b(?:not|never|without|no|don['’]t|do not|instead of|rather than|avoid)\b[^.!?;]{0,55}\b(?:new|another|separate|different|second|additional|duplicate|copy)\b/i

export function requestsSeparateTable(prompt: string) {
  return (createSeparate.test(prompt) || copyExisting.test(prompt)) && !negativeCopy.test(prompt)
}
