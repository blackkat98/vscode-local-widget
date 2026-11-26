import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import * as vscode from 'vscode'

export function activate(context: vscode.ExtensionContext) {
    const provider = new ProfileWebviewProvider(context)

    context.subscriptions.push(
        vscode.window.registerWebviewViewProvider(
            ProfileWebviewProvider.viewType,
            provider,
            {
                webviewOptions: {
                    retainContextWhenHidden: true,
                },
            },
        ),
        vscode.commands.registerCommand('profileWidget.editMarkdown', async () => {
            const targetPath = provider.resolveMarkdownPath()
            const doc = await vscode.workspace.openTextDocument(targetPath)
            await vscode.window.showTextDocument(doc, { preview: false })
        }),
        vscode.commands.registerCommand('profileWidget.refresh', async () => {
            await provider.render()
        }),
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (
                event.affectsConfiguration('profileWidget.tabTitle') ||
                event.affectsConfiguration('profileWidget.markdownPath')
            ) {
                provider.resetWatcher()
                void provider.render()
            }
        }),
        vscode.workspace.onDidSaveTextDocument((document) => {
            if (path.resolve(document.uri.fsPath) === path.resolve(provider.resolveMarkdownPath())) {
                void provider.render()
            }
        }),
    )
}

export function deactivate() {}

class ProfileWebviewProvider implements vscode.WebviewViewProvider {
    public static readonly viewType = 'profileWidget.card'

    private view?: vscode.WebviewView
    private watcher?: vscode.FileSystemWatcher
    private watchedPath?: string

    constructor(private readonly context: vscode.ExtensionContext) {}

    public resolveWebviewView(webviewView: vscode.WebviewView) {
        this.view = webviewView

        webviewView.webview.options = {
            enableScripts: false,
            localResourceRoots: [this.context.extensionUri],
        }

        webviewView.onDidDispose(() => {
            this.disposeWatcher()
            this.view = undefined
        })

        this.resetWatcher()
        void this.render()
    }

    public resolveMarkdownPath(): string {
        const config = vscode.workspace.getConfiguration('profileWidget')
        const configuredPath = config.get<string>('markdownPath', '').trim()

        if (configuredPath) {
            const expandedPath = configuredPath.startsWith('~/')
                ? path.join(os.homedir(), configuredPath.slice(2))
                : configuredPath
            return path.resolve(expandedPath)
        }

        const storageDir = this.context.globalStorageUri.fsPath
        if (!fs.existsSync(storageDir)) {
            fs.mkdirSync(storageDir, { recursive: true })
        }

        const persistentFile = path.join(storageDir, 'PROFILE.md')
        if (!fs.existsSync(persistentFile)) {
            const bundledTemplate = path.join(this.context.extensionPath, 'PROFILE.md')
            if (fs.existsSync(bundledTemplate)) {
                fs.copyFileSync(bundledTemplate, persistentFile)
            } else {
                fs.writeFileSync(
                    persistentFile,
                    '# bl4ckk4t\n\nEdit this file via the **Edit PROFILE.md** button or `profileWidget.markdownPath` setting.\n',
                    'utf-8',
                )
            }
        }

        return persistentFile
    }

    public resetWatcher() {
        const targetPath = this.resolveMarkdownPath()
        if (this.watchedPath === targetPath && this.watcher) {
            return
        }

        this.disposeWatcher()
        this.watchedPath = targetPath

        const pattern = new vscode.RelativePattern(
            vscode.Uri.file(path.dirname(targetPath)),
            path.basename(targetPath),
        )
        this.watcher = vscode.workspace.createFileSystemWatcher(pattern)
        this.watcher.onDidChange(() => void this.render())
        this.watcher.onDidCreate(() => void this.render())
    }

    private disposeWatcher() {
        if (this.watcher) {
            this.watcher.dispose()
            this.watcher = undefined
        }
        this.watchedPath = undefined
    }

    public async render() {
        if (!this.view) {
            return
        }

        const targetPath = this.resolveMarkdownPath()
        this.resetWatcher()

        let rawMarkdown = '# bl4ckk4t\n\nMarkdown file not found.'
        if (fs.existsSync(targetPath)) {
            rawMarkdown = fs.readFileSync(targetPath, 'utf-8')
        }

        const config = vscode.workspace.getConfiguration('profileWidget')
        const configuredTitle = config.get<string>('tabTitle', 'bl4ckk4t').trim()
        const firstHeading = rawMarkdown.match(/^#\s+(.+)$/m)?.[1]?.trim()
        this.view.title = configuredTitle || firstHeading || 'bl4ckk4t'

        const { marked } = await import('marked')
        const renderedHtml = await marked.parse(rawMarkdown, {
            gfm: true,
            breaks: true,
        })

        this.view.webview.html = this.wrapHtml(renderedHtml)
    }

    private wrapHtml(bodyHtml: string): string {
        const csp = [
            "default-src 'none'",
            "img-src https: http: data:",
            "style-src 'unsafe-inline'",
        ].join('; ')

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="${csp}" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
        body {
            color: var(--vscode-foreground);
            font-family: var(--vscode-font-family);
            font-size: var(--vscode-font-size);
            line-height: 1.5;
            padding: 12px 16px;
            margin: 0;
        }
        h1, h2, h3, h4 {
            color: var(--vscode-editor-foreground);
            margin-top: 0.8em;
            margin-bottom: 0.4em;
            border-bottom: 1px solid var(--vscode-panel-border);
            padding-bottom: 4px;
        }
        h1:first-child, h2:first-child {
            margin-top: 0;
        }
        a {
            color: var(--vscode-textLink-foreground);
            text-decoration: none;
        }
        a:hover {
            color: var(--vscode-textLink-activeForeground);
            text-decoration: underline;
        }
        code {
            font-family: var(--vscode-editor-font-family);
            background: var(--vscode-textCodeBlock-background);
            padding: 2px 5px;
            border-radius: 4px;
        }
        pre {
            background: var(--vscode-textCodeBlock-background);
            padding: 10px 12px;
            border-radius: 6px;
            overflow-x: auto;
        }
        pre code {
            background: transparent;
            padding: 0;
        }
        blockquote {
            margin: 8px 0;
            padding: 4px 12px;
            border-left: 3px solid var(--vscode-textBlockQuote-border);
            background: var(--vscode-textBlockQuote-background);
        }
        table {
            border-collapse: collapse;
            width: 100%;
            margin: 10px 0;
        }
        th, td {
            border: 1px solid var(--vscode-panel-border);
            padding: 6px 10px;
            text-align: left;
        }
        img {
            max-width: 100%;
            height: auto;
            vertical-align: middle;
        }
    </style>
</head>
<body>
    ${bodyHtml}
</body>
</html>`
    }
}
