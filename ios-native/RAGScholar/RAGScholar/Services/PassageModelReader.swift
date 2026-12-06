import CoreML
import Foundation

struct ReadingAnswer: Equatable, Sendable {
    let answer: String
    let passage: String
    let page: Int
}

enum ReadingError: LocalizedError {
    case resources, unreadable, tooLarge, full, signInAgain
    var errorDescription: String? {
        switch self {
        case .resources: return "The reading model is missing from this build."
        case .unreadable: return "Choose a text document or a PDF with a readable text layer."
        case .tooLarge: return "Choose up to 24 pages and 60,000 characters in a file under 4 MB."
        case .full: return "Your 12 library places are full. Remove a saved document to make room."
        case .signInAgain: return "Sign in again to confirm your account."
        }
    }
}

/// A SQuAD 2 span reader. Every token keeps its range in the original text.
actor PassageModelReader {
    static let shared = PassageModelReader()
    private var model: MLModel?
    private var vocabulary: [String: Int] = [:]
    private static let regex = try! NSRegularExpression(pattern: #"[\p{L}\p{M}\p{N}]+|[^\s]"#)
    private let stopWords = Set("a an and are as at be by can did do does for from had has have how in is it its of on or that the there this to was were what when where which who why with".split(separator: " ").map(String.init))

    private struct Token {
        let id: Int
        let range: NSRange
    }
    private struct Candidate {
        let page: Int
        let text: String
        let tokens: [Token]
        let overlap: Int
    }

    private func prepare() throws {
        guard model == nil else { return }
        guard let modelURL = Bundle.main.url(forResource: "PassageModel", withExtension: "mlmodelc"),
              let wordsURL = Bundle.main.url(forResource: "passage-vocab", withExtension: "txt") else { throw ReadingError.resources }
        let words = try String(contentsOf: wordsURL, encoding: .utf8).components(separatedBy: .newlines)
        vocabulary = Dictionary(words.enumerated().map { ($0.element, $0.offset) }, uniquingKeysWith: { first, _ in first })
        let configuration = MLModelConfiguration()
        configuration.computeUnits = .cpuOnly
        model = try MLModel(contentsOf: modelURL, configuration: configuration)
    }

    private func matches(_ text: String) -> [NSTextCheckingResult] {
        Self.regex.matches(in: text, range: NSRange(text.startIndex..., in: text))
    }

    private func tokens(_ text: String) -> [Token] {
        let original = text as NSString
        return matches(text).flatMap { match -> [Token] in
            let raw = original.substring(with: match.range)
            let word = raw.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Locale(identifier: "en_US_POSIX")).lowercased() as NSString
            if let id = vocabulary[word as String] { return [Token(id: id, range: match.range)] }
            if word.length > 100 || word.length != match.range.length { return [Token(id: 100, range: match.range)] }
            var result: [Token] = []
            var start = 0
            while start < word.length {
                var end = word.length
                var found: Int?
                while end > start {
                    let sub = word.substring(with: NSRange(location: start, length: end - start))
                    if let id = vocabulary[(start == 0 ? "" : "##") + sub] { found = id; break }
                    end -= 1
                }
                guard let found else { return [Token(id: 100, range: match.range)] }
                result.append(Token(id: found, range: NSRange(location: match.range.location + start, length: end - start)))
                start = end
            }
            return result
        }
    }

    private func searchTerms(_ text: String) -> Set<String> {
        Set(text.lowercased().split { !$0.isLetter && !$0.isNumber }.map(String.init)).subtracting(stopWords)
    }

    static func followUp(_ question: String, previous: String?) -> String {
        guard let previous, let match = question.range(of: #"^(and\s+)?(what|how) about\s+"#, options:[.regularExpression,.caseInsensitive]) else { return question }
        let focus = String(question[match.upperBound...]).trimmingCharacters(in:.punctuationCharacters.union(.whitespacesAndNewlines))
        guard let last = focus.split(separator:" ").last, last.count > 2 else { return question }
        let pattern = #"\b(the|a|an|our|their)\s+([\w-]+\s+){0,2}"# + NSRegularExpression.escapedPattern(for:String(last)) + #"\b"#
        if let range = previous.range(of:pattern, options:[.regularExpression,.caseInsensitive]) {
            return previous.replacingCharacters(in:range,with:focus)
        }
        return previous + " Specifically, " + focus + "?"
    }

    private func rankedWindows(_ question: String, pages: [String], questionLength: Int) -> [Candidate] {
        let terms = searchTerms(question)
        var candidates: [Candidate] = []
        for (index, text) in pages.enumerated() {
            let original = text as NSString
            let all = tokens(text)
            let size = 192 - questionLength - 3
            for start in stride(from: 0, to: all.count, by: size - 28) {
                let window = Array(all[start..<min(all.count, start + size)])
                guard let first = window.first, let last = window.last else { continue }
                let excerpt = original.substring(with: NSUnionRange(first.range, last.range))
                let overlap = terms.intersection(searchTerms(excerpt)).count
                if overlap > 0 { candidates.append(Candidate(page: index, text: text, tokens: window, overlap: overlap)) }
                if start + size >= all.count { break }
            }
        }
        return candidates.sorted { $0.overlap > $1.overlap }
    }

    func excerpts(_ question: String, pages: [String]) throws -> [(page: Int, text: String)] {
        try prepare()
        let windows = rankedWindows(question, pages: pages, questionLength: min(48,tokens(question).count))
        return windows.prefix(3).compactMap { candidate in
            guard let first = candidate.tokens.first, let last = candidate.tokens.last else { return nil }
            return (candidate.page + 1,(candidate.text as NSString).substring(with: NSUnionRange(first.range,last.range)))
        }
    }

    func answer(_ question: String, pages: [String]) throws -> ReadingAnswer? {
        try prepare()
        guard let model else { throw ReadingError.resources }
        let query = Array(tokens(question).prefix(48))
        let candidates = rankedWindows(question, pages: pages, questionLength: query.count)
        var best: (score: Double, result: ReadingAnswer)?
        for candidate in candidates.prefix(4) {
            try Task.checkCancellation()
            let offset = query.count + 2
            let ids = [101] + query.map(\.id) + [102] + candidate.tokens.map(\.id) + [102]
            func array(_ values: [Int]) throws -> MLMultiArray {
                let result = try MLMultiArray(shape: [1, 192], dataType: .int32)
                for i in 0..<192 { result[i] = NSNumber(value: i < values.count ? values[i] : 0) }
                return result
            }
            let inputs = try MLDictionaryFeatureProvider(dictionary: [
                "input_ids": array(ids), "attention_mask": array(Array(repeating: 1, count: ids.count)),
                "token_type_ids": array(Array(repeating: 0, count: offset) + Array(repeating: 1, count: ids.count-offset)),
            ])
            let output = try model.prediction(from: inputs)
            guard let starts = output.featureValue(for: "start_logits")?.multiArrayValue,
                  let ends = output.featureValue(for: "end_logits")?.multiArrayValue else { throw ReadingError.resources }
            let nullScore = starts[0].doubleValue + ends[0].doubleValue
            for i in candidate.tokens.indices {
                for j in i..<min(candidate.tokens.count, i + 32) {
                    let score = starts[offset+i].doubleValue + ends[offset+j].doubleValue - nullScore
                    guard score > 0.5 && score > (best?.score ?? -.infinity) else { continue }
                    let original = candidate.text as NSString
                    let range = NSUnionRange(candidate.tokens[i].range, candidate.tokens[j].range)
                    let passageRange = NSUnionRange(candidate.tokens[0].range, candidate.tokens[candidate.tokens.count-1].range)
                    best = (score, ReadingAnswer(answer: original.substring(with: range), passage: original.substring(with: passageRange), page: candidate.page+1))
                }
            }
        }
        return best?.result
    }
}
