# Leafmark for Windows

A small C# app on .NET 10 (WinForms) that hosts the interface in Microsoft WebView2. The interface (tabs, editor, sidebar, settings) is in [`Leafmark/ui`](Leafmark/ui); the preview inside it is the same renderer the Mac app uses, from [`../renderer/dist`](../renderer/dist).

## Build

Needs the [.NET 10 SDK](https://dotnet.microsoft.com/download). From PowerShell, in the repository:

```powershell
./windows/build.ps1                 # windows/out/x64/Leafmark.exe
./windows/build.ps1 -Run            # build and start it
./windows/build.ps1 -Arch arm64     # for Windows on Arm
./windows/build.ps1 -Zip            # also dist/Leafmark-<version>-windows-x64.zip
```

The build is self-contained (no .NET install needed) and puts the interface in a `web` folder next to `Leafmark.exe`. People need the Microsoft Edge WebView2 Runtime, which Windows 11 and most Windows 10 computers already have.

`Leafmark.exe --screenshots <folder>` opens the syntax showcase in a few layouts, saves a PNG of each and quits. The GitHub build runs it as a check.

## Trying the interface without Windows

The interface is plain HTML, CSS and JavaScript. `node windows/test/ui-test.mjs [folder]` runs it in Chromium (the engine inside WebView2) with a stand-in for `Leafmark.exe`, checks the main features and can save screenshots. Run `npm install` in the repository first.

## Layout

| File | What it does |
|---|---|
| `Program.cs`, `SingleInstance.cs` | Start-up; a second start hands its files to the running Leafmark |
| `MainForm.cs` | The window, WebView2 set-up, serving images next to documents, closing, theme |
| `Bridge.cs` | Requests from the interface: open, save, drafts, export, links and so on |
| `Files.cs` | Reading and writing files, keeping their encoding and line endings |
| `Drafts.cs`, `Storage.cs` | Drafts folder, settings, recent files and open tabs in `%APPDATA%\Leafmark` |
| `Exporter.cs` | PDF export through a hidden web view |
| `OpenWith.cs` | Adds Leafmark to "Open with" for Markdown files |
| `Screenshots.cs` | The `--screenshots` check |
| `ui/` | The interface |
