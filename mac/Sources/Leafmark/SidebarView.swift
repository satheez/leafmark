import AppKit
import SwiftUI

enum SidebarTab: String, CaseIterable, Identifiable {
    case files, outline
    var id: String { rawValue }
}

/// Left sidebar: Files (drafts + recent) or Outline (headings of this document).
struct SidebarView: View {
    let currentURL: URL?
    let text: String
    @ObservedObject var scroll: ScrollState
    let onSelectHeading: (OutlineItem) -> Void

    @AppStorage("sidebarTab") private var tab = SidebarTab.files.rawValue

    var body: some View {
        Group {
            if tab == SidebarTab.outline.rawValue {
                OutlineList(text: text, scroll: scroll, onSelect: onSelectHeading)
            } else {
                FilesList(currentURL: currentURL)
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            Picker("Sidebar", selection: $tab) {
                Text("Files").tag(SidebarTab.files.rawValue)
                Text("Outline").tag(SidebarTab.outline.rawValue)
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
        }
    }
}

/// Headings of the current document; click to jump, the current section is highlighted.
private struct OutlineList: View {
    let text: String
    @ObservedObject var scroll: ScrollState
    let onSelect: (OutlineItem) -> Void

    var body: some View {
        let items = Outline.parse(text)
        let active = Outline.active(in: items, at: scroll.topLine)
        let minLevel = items.map(\.level).min() ?? 1
        if items.isEmpty {
            VStack(spacing: 6) {
                Image(systemName: "list.bullet.indent")
                    .font(.title2)
                    .foregroundStyle(.tertiary)
                Text("No headings yet")
                    .foregroundStyle(.secondary)
                Text("Lines starting with # appear here.")
                    .font(.caption)
                    .foregroundStyle(.tertiary)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            ScrollViewReader { proxy in
                List {
                    ForEach(items) { item in
                        let isActive = item == active
                        Button {
                            onSelect(item)
                        } label: {
                            HStack(spacing: 6) {
                                RoundedRectangle(cornerRadius: 1)
                                    .fill(isActive ? Color.leaf : Color.clear)
                                    .frame(width: 2, height: 14)
                                Text(item.title)
                                    .font(item.level == minLevel ? .body.weight(.semibold) : .body)
                                    .foregroundStyle(isActive ? Color.leaf : (item.level > minLevel + 1 ? Color.secondary : Color.primary))
                                    .lineLimit(1)
                                Spacer(minLength: 0)
                            }
                            .padding(.leading, CGFloat(item.level - minLevel) * 12)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .id(item.id)
                        .help(item.title)
                    }
                }
                .listStyle(.sidebar)
                .onChange(of: active?.id) { _, id in
                    guard let id else { return }
                    withAnimation(.easeOut(duration: 0.15)) { proxy.scrollTo(id) }
                }
            }
        }
    }
}

/// Auto-saved drafts and recently opened files.
private struct FilesList: View {
    let currentURL: URL?

    @ObservedObject private var store = DraftStore.shared
    @State private var selection: URL?
    @State private var pendingDelete: DraftStore.Draft?

    /// Empty drafts are only listed while they are the document in this window.
    private var visibleDrafts: [DraftStore.Draft] {
        store.drafts.filter { !$0.isEmpty || isCurrent($0.url) }
    }

    var body: some View {
        List(selection: $selection) {
            Section {
                if visibleDrafts.isEmpty {
                    Text("No drafts yet. Press ⌘N to start one.")
                        .font(.callout)
                        .foregroundStyle(.secondary)
                        .padding(.vertical, 4)
                        .selectionDisabled()
                }
                ForEach(visibleDrafts) { draft in
                    DraftRow(draft: draft, isCurrent: isCurrent(draft.url)) {
                        pendingDelete = draft
                    }
                    .tag(draft.url)
                    .contextMenu {
                        Button("Open") { store.open(draft.url) }
                        Button("Show in Finder") {
                            NSWorkspace.shared.activateFileViewerSelecting([draft.url])
                        }
                        Divider()
                        Button("Delete Draft…", role: .destructive) { pendingDelete = draft }
                    }
                }
            } header: {
                HStack {
                    Text("Drafts")
                    Spacer()
                    Button {
                        store.createAndOpen()
                    } label: {
                        Image(systemName: "plus")
                    }
                    .buttonStyle(.borderless)
                    .help("New Draft (⌘N)")
                }
            }

            if !store.recents.isEmpty {
                Section("Recent") {
                    ForEach(store.recents) { file in
                        Label {
                            VStack(alignment: .leading, spacing: 1) {
                                Text(file.name).lineLimit(1)
                                Text(file.folder)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                            }
                        } icon: {
                            Image(systemName: "doc.text")
                        }
                        .tag(file.url)
                        .contextMenu {
                            Button("Open") { store.open(file.url) }
                            Button("Show in Finder") {
                                NSWorkspace.shared.activateFileViewerSelecting([file.url])
                            }
                        }
                    }
                }
            }
        }
        .listStyle(.sidebar)
        .onAppear {
            selection = currentURL
            store.refreshRecents()
        }
        .onChange(of: currentURL) { _, newValue in selection = newValue }
        .onChange(of: selection) { _, newValue in
            guard let url = newValue, !isCurrent(url) else { return }
            store.open(url)
            // Keep this window's own document highlighted.
            DispatchQueue.main.async { selection = currentURL }
        }
        .onDeleteCommand {
            if let url = selection, let draft = store.drafts.first(where: { $0.url == url }) {
                pendingDelete = draft
            }
        }
        .confirmationDialog(
            "Delete “\(pendingDelete?.title ?? "")”?",
            isPresented: Binding(get: { pendingDelete != nil }, set: { if !$0 { pendingDelete = nil } }),
            presenting: pendingDelete
        ) { draft in
            Button("Move to Trash", role: .destructive) { store.delete(draft) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("The draft will be moved to the Trash.")
        }
    }

    private func isCurrent(_ url: URL) -> Bool {
        currentURL?.standardizedFileURL == url.standardizedFileURL
    }
}

private struct DraftRow: View {
    let draft: DraftStore.Draft
    let isCurrent: Bool
    let onDelete: () -> Void
    @State private var hovering = false

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: draft.isEmpty ? "doc" : "doc.plaintext")
                .foregroundStyle(isCurrent ? Color.leaf : .secondary)
                .frame(width: 16)
                .padding(.top, 2)
            VStack(alignment: .leading, spacing: 2) {
                Text(draft.title)
                    .fontWeight(isCurrent ? .semibold : .regular)
                    .foregroundStyle(draft.isEmpty ? .secondary : .primary)
                    .lineLimit(1)
                HStack(spacing: 4) {
                    Text(draft.modified.formatted(.relative(presentation: .named)))
                    if !draft.snippet.isEmpty {
                        Text("·")
                        Text(draft.snippet).lineLimit(1)
                    }
                }
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)
            }
            Spacer(minLength: 0)
            if hovering {
                Button(action: onDelete) {
                    Image(systemName: "trash")
                        .font(.caption)
                }
                .buttonStyle(.borderless)
                .foregroundStyle(.secondary)
                .help("Delete draft")
            }
        }
        .padding(.vertical, 3)
        .contentShape(Rectangle())
        .onHover { hovering = $0 }
    }
}
