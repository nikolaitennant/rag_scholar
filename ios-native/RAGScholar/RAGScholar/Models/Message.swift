//
//  Message.swift
//  RAGScholar
//
//  Model for chat messages
//

import Foundation

extension Date {
    static func studyTimestamp(_ value: String?) -> Date? {
        guard let value else { return nil }
        return (try? Date.ISO8601FormatStyle(includingFractionalSeconds: true).parse(value))
            ?? (try? Date.ISO8601FormatStyle().parse(value))
            ?? (try? Date.ISO8601FormatStyle().year().month().day().parse(value))
    }
}

struct Message: Codable, Identifiable, Hashable {
    let id = UUID()
    let role: MessageRole
    let content: String
    let timestamp: String?
    let citations: [Citation]?

    var attributedContent: AttributedString {
        var result = AttributedString(content)
        guard role == .assistant else { return result }
        for citation in citations ?? [] {
            guard let number = Int(citation.id), number > 0,
                  let link = URL(string: "ragscholar-source://citation/\(number)") else { continue }
            var label = AttributedString("[\(number)]")
            label.link = link
            for marker in ["[CITE:\(number)]", "[#\(number)]"] {
                while let range = result.range(of: marker) {
                    result.replaceSubrange(range, with: label)
                }
            }
        }
        return result
    }

    enum MessageRole: String, Codable {
        case user
        case assistant
    }

    enum CodingKeys: String, CodingKey {
        case role
        case content
        case timestamp
        case citations
    }

    init(role: MessageRole, content: String, timestamp: String? = nil, citations: [Citation]? = nil) {
        self.role = role
        self.content = content
        self.timestamp = timestamp
        self.citations = citations
    }
}

struct Citation: Codable, Identifiable, Hashable {
    let id: String
    let source: String
    var documentId: String? = nil
    let page: Int?
    let preview: String
    let relevanceScore: Double?

    enum CodingKeys: String, CodingKey {
        case id
        case source
        case documentId = "document_id"
        case page
        case preview
        case relevanceScore = "relevance_score"
    }
}

struct ChatSession: Codable, Identifiable, Hashable {
    let id: String
    var name: String
    let messageCount: Int?
    let createdAt: String?
    let updatedAt: String?
    let classId: String?
    let preview: String?
    let className: String?
    let domain: String?

    enum CodingKeys: String, CodingKey {
        case id
        case name
        case messageCount = "message_count"
        case createdAt = "created_at"
        case updatedAt = "updated_at"
        case classId = "class_id"
        case preview
        case className = "class_name"
        case domain
    }
}
