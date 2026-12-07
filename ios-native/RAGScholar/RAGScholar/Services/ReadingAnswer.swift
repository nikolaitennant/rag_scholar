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
        case .tooLarge: return "Choose up to 24 pages and 60,000 characters in a file under 4 MB."
        case .tooManyPages(let count): return "This PDF has \(count) pages. Export the chapter you need as a PDF of 24 pages or fewer, then add it here."
        case .full: return "Your 12 library places are full. Remove a saved document to make room."
        case .signInAgain: return "Sign in again to confirm your account."
        }
    }
}
