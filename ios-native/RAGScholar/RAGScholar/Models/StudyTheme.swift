import Foundation
import SwiftUI

struct StudyTheme: Decodable, Identifiable {
    let id, name: String
    let price: Int
    let lightAccent, darkAccent, lightPaper, darkPaper: String

    static let catalogue: [StudyTheme] = {
        guard let url = Bundle.main.url(forResource: "ThemeCatalogue", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let themes = try? JSONDecoder().decode([StudyTheme].self, from: data) else { return [] }
        return themes
    }()

    private func colour(_ hex: String) -> Color {
        let rgb = UInt32(hex.dropFirst(), radix: 16) ?? 0
        return Color(.sRGB, red: Double((rgb >> 16) & 255) / 255,
                     green: Double((rgb >> 8) & 255) / 255, blue: Double(rgb & 255) / 255)
    }

    func accent(_ scheme: ColorScheme) -> Color { colour(scheme == .dark ? darkAccent : lightAccent) }
    func paper(_ scheme: ColorScheme) -> Color { colour(scheme == .dark ? darkPaper : lightPaper) }
}

struct StudyThemeWallet: Equatable {
    static let awards = ["first_chat": 10, "upload_document": 15, "create_class": 20]
    private(set) var earned: [String: String]
    private(set) var owned: [String]
    private(set) var active: String

    init(state: [String: Any], firstUpload: String? = nil) {
        let saved = state["themeRewards"] as? [String: Any]
        var dates = (saved?["earned"] as? [String: String] ?? [:]).filter { Self.awards[$0.key] != nil }
        func firstDate(_ key: String) -> String? {
            (state[key] as? [[String: Any]])?.compactMap { $0["created_at"] as? String }.min()
        }
        let observed = ["first_chat": firstDate("sessions"), "upload_document": firstUpload,
                        "create_class": firstDate("classes")]
        for (key, value) in observed {
            if let value, !value.isEmpty { dates[key] = min(dates[key] ?? value, value) }
        }
        earned = dates
        let savedIDs = saved?["owned"] as? [String] ?? []
        owned = StudyTheme.catalogue.filter { $0.price > 0 && savedIDs.contains($0.id) }.map(\.id)
        let selection = saved?["active"] as? String ?? "classic"
        active = owned.contains(selection) ? selection : "classic"
    }

    var stored: [String: Any] { ["earned": earned, "owned": owned, "active": active] }
    var earnedPoints: Int { earned.keys.reduce(0) { $0 + (Self.awards[$1] ?? 0) } }
    var remaining: Int { earnedPoints - StudyTheme.catalogue.filter { owned.contains($0.id) }.reduce(0) { $0 + $1.price } }

    mutating func select(_ id: String) throws {
        guard let theme = StudyTheme.catalogue.first(where: { $0.id == id }) else { throw SelectionError.unknown }
        if theme.price > 0 && !owned.contains(id) {
            guard remaining >= theme.price else { throw SelectionError.insufficientPoints }
            owned.append(id)
        }
        active = id
    }

    enum SelectionError: LocalizedError {
        case unknown, insufficientPoints
        var errorDescription: String? {
            switch self {
            case .unknown: return "Choose a theme from the store."
            case .insufficientPoints: return "You need more points to unlock this theme."
            }
        }
    }
}
