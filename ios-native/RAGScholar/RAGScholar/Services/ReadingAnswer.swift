import Foundation

struct ReadingAnswer: Equatable, Sendable {
    let answer: String
    let passage: String
    let page: Int
}

enum ReadingError: LocalizedError {
    case resources, unreadable, tooLarge, tooManyPages(Int), full, signInAgain
    var errorDescription: String? {
        switch self {
        case .resources: return "The sample reading is missing from this build."
        case .unreadable: return "Choose a text document or a PDF with a readable text layer."
        case .tooLarge: return "Choose a shorter page range or a file under 4 MB. Each reading can hold 60,000 bytes of text."
        case .tooManyPages(let count): return "This PDF has \(count) pages. Choose up to 24 consecutive study pages."
        case .full: return "Your 12 library places are full. Remove a saved document to make room."
        case .signInAgain: return "Sign in again to confirm your account."
        }
    }
}
