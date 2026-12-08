//
//  UserClass.swift
//  RAGScholar
//
//  Model for user-created classes
//

import Foundation

struct UserClass: Codable, Identifiable, Hashable {
    let id: String
    var name: String
    var kind: String? = nil
    var domainType: DomainType
    var description: String?
    var documents: [String]?
    let createdAt: String?
    let updatedAt: String?

    var symbol: String {
        if kind == "project" { return "folder" }
        return artwork?.symbol ?? "book.closed"
    }

    var artwork: CourseArtwork? {
        switch domainType {
        case .law: return .law
        case .science: return .science
        case .medicine: return .medicine
        case .business: return .business
        case .history: return .history
        case .computerScience: return .computing
        case .engineering: return .engineering
        case .literature: return .literature
        case .general: return CourseArtwork.forTitle(name)
        }
    }

    enum CodingKeys: String, CodingKey {
        case id, name, kind, description, documents
        case domainType = "domain_type"
        case createdAt = "created_at"
        case updatedAt = "updated_at"
    }
}

enum CourseArtwork: String, CaseIterable {
    case film, statistics, science, medicine, computing, engineering, literature, history, law, business

    var symbol: String {
        switch self {
        case .film: return "film"
        case .statistics: return "chart.bar.xaxis"
        case .science: return "flask"
        case .medicine: return "stethoscope"
        case .computing: return "desktopcomputer"
        case .engineering: return "gearshape.2"
        case .literature: return "text.book.closed"
        case .history: return "globe.europe.africa"
        case .law: return "scalemass"
        case .business: return "briefcase"
        }
    }

    // Older courses often have the General subject. Only recognise whole subject words or course codes.
    static func forTitle(_ name: String) -> Self? {
        let words = Set(name.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "en_US_POSIX"))
            .lowercased().components(separatedBy: CharacterSet.letters.inverted).filter { !$0.isEmpty })
        return subjects.first { !words.isDisjoint(with: $0.1) }?.0
    }

    private static let subjects: [(Self, Set<String>)] = [
        (.film, ["film", "filmmaking", "cinema", "cinematography", "animation"]),
        (.statistics, ["statistics", "statistical", "stats", "stat", "probability", "math", "mathematics", "calculus", "econometrics"]),
        (.medicine, ["medicine", "medical", "clinical", "nursing", "anatomy"]),
        (.computing, ["computing", "computer", "cs", "programming", "algorithms", "informatics"]),
        (.engineering, ["engineering", "circuits", "mechanics", "robotics"]),
        (.law, ["law", "legal", "jurisprudence"]),
        (.literature, ["literature", "poetry", "fiction", "writing"]),
        (.history, ["history", "historical", "archaeology"]),
        (.business, ["business", "economics", "finance", "accounting", "econ"]),
        (.science, ["science", "biology", "chemistry", "physics", "ecology", "psychology", "biochemistry", "neuroscience"])
    ]
}

enum DomainType: String, Codable, CaseIterable {
    case general
    case law
    case science
    case medicine
    case business
    case history
    case computerScience = "computer_science"
    case engineering
    case literature

    var displayName: String {
        switch self {
        case .general: return "General"
        case .law: return "Law"
        case .science: return "Science"
        case .medicine: return "Medicine"
        case .business: return "Business"
        case .history: return "History"
        case .computerScience: return "Computer Science"
        case .engineering: return "Engineering"
        case .literature: return "Literature"
        }
    }

    var shortName: String {
        switch self {
        case .general: return "General"
        case .law: return "Law"
        case .science: return "Science"
        case .medicine: return "Medicine"
        case .business: return "Business"
        case .history: return "History"
        case .computerScience: return "CS"
        case .engineering: return "Eng"
        case .literature: return "Lit"
        }
    }

    var icon: String {
        switch self {
        case .general: return "house.fill"
        case .law: return "book.fill"
        case .science: return "flask.fill"
        case .medicine: return "heart.fill"
        case .business: return "briefcase.fill"
        case .history: return "clock.fill"
        case .computerScience: return "chevron.left.forwardslash.chevron.right"
        case .engineering: return "gearshape.fill"
        case .literature: return "pencil.and.outline"
        }
    }

    var color: String {
        switch self {
        case .general: return "blue"
        case .law: return "orange"
        case .science: return "green"
        case .medicine: return "red"
        case .business: return "purple"
        case .history: return "pink"
        case .computerScience: return "cyan"
        case .engineering: return "orange"
        case .literature: return "indigo"
        }
    }
}
