/**
 * Vigila en el disco un archivo concreto, aunque todavía no exista o esté
 * fuera del workspace.
 *
 * @param {any} vscodeApi
 * @param {string} path identidad normalizada, con «/»
 * @param {() => void} listener
 */
export function watchSourceFile(vscodeApi, path, listener) {
    const { Uri, RelativePattern, workspace } = vscodeApi;
    const separator = path.lastIndexOf("/");
    const watcher = workspace.createFileSystemWatcher(
        new RelativePattern(Uri.file(path.slice(0, separator + 1)), path.slice(separator + 1))
    );
    const subscriptions = [
        watcher.onDidChange(listener),
        watcher.onDidCreate(listener),
        watcher.onDidDelete(listener)
    ];

    return {
        dispose() {
            for (const subscription of subscriptions) {
                subscription.dispose();
            }
            watcher.dispose();
        }
    };
}
