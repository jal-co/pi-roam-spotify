// Overlays render outside the page's own tree: into one element of the kit's own, so its styles (all scoped to
// `[data-ui="<plugin>"]`) reach them.
/** The plugin this build is for (`build.mjs`). */
declare const KIT_SCOPE: string

let root: HTMLElement | undefined

export function portalRoot(): HTMLElement {
  if (!root?.isConnected) {
    root = document.createElement("div")
    root.dataset.ui = KIT_SCOPE
    document.body.append(root)
  }
  return root
}
