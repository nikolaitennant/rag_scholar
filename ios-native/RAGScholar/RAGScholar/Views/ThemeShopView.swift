import SwiftUI

struct ThemeShopView: View {
    @ObservedObject private var manager = ThemeManager.shared
    @Environment(\.colorScheme) private var scheme
    @State private var pending: String?
    @State private var notice: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Workspace themes").font(.title2.bold())
            Text("Choose the colours for your workspace. Each unlock follows your account across devices.")
                .font(.subheadline).foregroundStyle(.secondary)
            if let error = manager.storeError {
                Text(error).font(.callout)
            } else if let wallet = manager.wallet {
                ForEach(StudyTheme.catalogue) { theme in
                    Divider()
                    themeRow(theme, wallet: wallet)
                }
                if let notice { Text(notice).font(.footnote).accessibilityLabel(notice) }
            } else {
                ProgressView("Loading your themes…")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func themeRow(_ theme: StudyTheme, wallet: StudyThemeWallet) -> some View {
        let active = wallet.active == theme.id
        let owned = theme.price == 0 || wallet.owned.contains(theme.id)
        let needed = theme.price - wallet.remaining
        let label = active ? "In use" : owned ? "Apply" : needed > 0 ? "Need \(needed) more" : "Unlock · \(theme.price) pts"
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) {
                swatch(theme)
                themeName(theme, owned: owned)
                Spacer(minLength: 8)
                action(theme, label: label, disabled: active || (!owned && needed > 0))
            }
            VStack(alignment: .leading, spacing: 8) {
                HStack { swatch(theme); themeName(theme, owned: owned) }
                action(theme, label: label, disabled: active || (!owned && needed > 0))
            }
        }
    }

    private func swatch(_ theme: StudyTheme) -> some View {
        Image(systemName: "text.alignleft").font(.system(size: 17, weight: .semibold))
            .foregroundStyle(theme.accent(scheme))
            .frame(width: 44, height: 44).background(theme.paper(scheme), in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(theme.accent(scheme).opacity(0.4)))
            .accessibilityHidden(true)
    }

    private func themeName(_ theme: StudyTheme, owned: Bool) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(theme.name).font(.headline)
            Text(owned ? (theme.price == 0 ? "Included" : "Unlocked") : "\(theme.price) points")
                .font(.caption).foregroundStyle(.secondary)
        }
        .fixedSize(horizontal: true, vertical: false)
    }

    private func action(_ theme: StudyTheme, label: String, disabled: Bool) -> some View {
        Button(pending == theme.id ? "Saving…" : label) {
            pending = theme.id
            notice = nil
            Task {
                do {
                    try await manager.choose(theme.id)
                    notice = "\(theme.name) applied."
                } catch { notice = error.localizedDescription }
                pending = nil
            }
        }
        .buttonStyle(.bordered).tint(manager.workspaceAccent(scheme))
        .disabled(disabled || pending != nil)
        .accessibilityLabel("\(theme.name), \(label)")
        .fixedSize(horizontal: true, vertical: false)
    }
}
