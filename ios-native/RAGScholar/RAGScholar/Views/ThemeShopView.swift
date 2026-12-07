import SwiftUI

struct ThemeArtwork: View {
    let theme: StudyTheme
    var ratio: CGFloat = 2.5

    var body: some View {
        Color.clear
            .aspectRatio(ratio, contentMode: .fit)
            .overlay { Image("Theme-" + theme.id).resizable().scaledToFill() }
            .clipped()
            .accessibilityHidden(true)
    }
}

struct ThemeShopView: View {
    @EnvironmentObject private var manager: ThemeManager
    @Environment(\.colorScheme) private var scheme
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var previewID: String?
    @State private var saving = false
    @State private var notice: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            if let error = manager.storeError {
                ContentUnavailableView {
                    Label("Themes unavailable", systemImage: "wifi.exclamationmark")
                } description: { Text(error) } actions: { Button("Try again") { manager.retry() } }
            } else if let wallet = manager.wallet,
                      let picked = StudyTheme.catalogue.first(where: { $0.id == (previewID ?? wallet.active) }) {
                VStack(alignment: .leading, spacing: 0) {
                    ThemeArtwork(theme: picked)
                    VStack(alignment: .leading, spacing: 12) {
                        Text(picked.name)
                            .font(.system(.title, design: .serif).weight(.medium))
                        themeAction(picked, wallet)
                    }
                    .padding(16)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(picked.paper(scheme))
                }
                .clipShape(.rect(cornerRadius: 16))
                .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(picked.accent(scheme).opacity(0.25)) }

                LabeledContent("Your collection") {
                    Label("\(wallet.remaining) points", systemImage: "sparkle").font(.subheadline.weight(.medium))
                }
                .font(.headline)
                .accessibilityElement(children: .combine)

                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12, alignment: .top),
                                          count: typeSize.isAccessibilitySize ? 1 : 2), spacing: 16) {
                    ForEach(StudyTheme.catalogue) { theme in
                        Button {
                            previewID = theme.id
                            notice = nil
                        } label: {
                            VStack(alignment: .leading, spacing: 6) {
                                ThemeArtwork(theme: theme)
                                    .clipShape(.rect(cornerRadius: 9))
                                    .overlay {
                                        RoundedRectangle(cornerRadius: 9).strokeBorder(
                                            picked.id == theme.id ? Color.primary : Color.clear, lineWidth: 2)
                                    }
                                Text(theme.name).font(.subheadline.weight(.semibold))
                                Text(status(theme, wallet)).font(.caption).foregroundStyle(.secondary)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Preview \(theme.name), \(status(theme, wallet))")
                        .accessibilityAddTraits(picked.id == theme.id ? .isSelected : [])
                    }
                }
                if let notice { Text(notice).font(.footnote).accessibilityAddTraits(.updatesFrequently) }
                Divider()
                DisclosureGroup("How to earn points") {
                    VStack(spacing: 10) {
                        LabeledContent("Create your first class", value: "\(StudyThemeWallet.awards["create_class"] ?? 0)")
                        LabeledContent("Upload your first document", value: "\(StudyThemeWallet.awards["upload_document"] ?? 0)")
                        LabeledContent("Start your first chat", value: "\(StudyThemeWallet.awards["first_chat"] ?? 0)")
                    }
                    .font(.subheadline).padding(.vertical, 10)
                }
                .font(.subheadline)
                .tint(manager.workspaceAccent(scheme))
            } else {
                ProgressView("Loading your themes…").frame(maxWidth: .infinity).padding(.vertical, 32)
            }
        }
        .frame(maxWidth: 640, alignment: .leading)
    }

    private func status(_ theme: StudyTheme, _ wallet: StudyThemeWallet) -> String {
        if wallet.active == theme.id { return "In use" }
        if theme.price == 0 { return "Included" }
        if wallet.owned.contains(theme.id) { return "Unlocked" }
        return "\(theme.price) points"
    }

    @ViewBuilder
    private func themeAction(_ theme: StudyTheme, _ wallet: StudyThemeWallet) -> some View {
        let owned = theme.price == 0 || wallet.owned.contains(theme.id)
        if wallet.active == theme.id {
            Label("Current theme", systemImage: "checkmark.circle.fill")
                .font(.subheadline.weight(.medium)).foregroundStyle(theme.accent(scheme))
        } else if !owned && theme.price > wallet.remaining {
            Label("Earn \(theme.price - wallet.remaining) more points to unlock", systemImage: "lock")
                .font(.subheadline).foregroundStyle(.secondary)
        } else {
            Button {
                saving = true
                Task {
                    defer { saving = false }
                    do { try await manager.choose(theme.id) }
                    catch { notice = error.localizedDescription }
                }
            } label: {
                Text(saving ? "Saving…" : owned ? "Use this theme" : "Unlock for \(theme.price) points")
                    .font(.subheadline.weight(.semibold)).frame(minHeight: 32)
            }
            .buttonStyle(.bordered).tint(theme.accent(scheme)).disabled(saving)
            .accessibilityLabel(owned ? "Use \(theme.name)" : "Unlock \(theme.name) for \(theme.price) points")
        }
    }
}
