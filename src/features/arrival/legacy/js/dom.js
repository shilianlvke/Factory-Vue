let root = null

export function setDomRoot(next) {
  root = next || null
}

export function getDomRoot() {
  return root
}

export function queryInRoot(selector) {
  return (root || document).querySelector(selector)
}
