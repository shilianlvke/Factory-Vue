let root: any = null

export function setDomRoot(next: any) {
  root = next || null
}

export function getDomRoot() {
  return root
}

export function queryInRoot(selector: any) {
  return (root || document).querySelector(selector)
}
