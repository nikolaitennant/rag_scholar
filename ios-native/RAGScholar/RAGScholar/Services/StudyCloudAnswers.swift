import FirebaseAuth
import Foundation

enum StudyCloudAnswers {
    typealias Row = [String: Any]
    static func enabled(_ uid: String) -> Bool { UserDefaults.standard.bool(forKey: "study-cloud-" + uid) }
    static func setEnabled(_ enabled: Bool, uid: String) { UserDefaults.standard.set(enabled, forKey: "study-cloud-" + uid) }
    static func isComparison(_ question: String) -> Bool {
        question.range(of: #"\b(compare|comparison|contrast|both|each (source|document|study|paper)|differ(ent|ence|ences)?|agree|disagree|versus|vs)\b"#, options:[.caseInsensitive,.regularExpression]) != nil
    }
    static func citation(_ file: ReadingSource, page: Int, quote: String, number: Int) -> Row {
        var cite: Row = ["id":String(number),"source":file.name,"document_id":file.id,"preview":quote,"document_type":(file.name as NSString).pathExtension]
        if file.mime == "application/pdf" { cite["page"] = page }
        return cite
    }
    static func noteMissing(_ files: [ReadingSource], citations: [Row], lines: inout [String]) {
        let covered = Set(citations.compactMap { $0["document_id"] as? String })
        let missing = files.filter { !covered.contains($0.id) }.map(\.name)
        if !missing.isEmpty { lines.append("I couldn’t verify this detail in " + missing.joined(separator:", ") + ".") }
    }
    static func answer(_ question: String, files: [ReadingSource]) async throws -> (text:String, citations:[Row]) {
        guard let user = Auth.auth().currentUser else { throw ReadingError.signInAgain }
        var groups = [[(file:ReadingSource,page:Int,text:String)]]()
        for file in files {
            let excerpts = try await PassageModelReader.shared.excerpts(question, pages:file.pages)
            groups.append(excerpts.map { (file,$0.page,String($0.text.prefix(1000))) })
        }
        let picks = Array((0..<3).flatMap { i in groups.compactMap { $0.indices.contains(i) ? $0[i] : nil } }.prefix(8))
        let absent = "I couldn’t verify an answer in the documents for this chat."
        if !files.isEmpty && picks.isEmpty { return (absent,[]) }
        var request = URLRequest(url:URL(string:"https://rag-scholar-study-answers.nikolaitennant.workers.dev/answer")!)
        request.httpMethod = "POST"
        request.timeoutInterval = 50
        request.setValue("Bearer " + (try await user.getIDToken()), forHTTPHeaderField:"Authorization")
        request.setValue("application/json", forHTTPHeaderField:"Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject:["question":String(question.prefix(900)),"passages":picks.map { ["name":$0.file.name,"text":$0.text] }] as Row)
        let (data,response) = try await URLSession.shared.data(for:request)
        let reply = try JSONSerialization.jsonObject(with:data) as? Row
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            throw NSError(domain:"StudyAnswers",code:1,userInfo:[NSLocalizedDescriptionKey:reply?["error"] as? String ?? "The shared answer model is unavailable."])
        }
        if files.isEmpty, let answer = reply?["answer"] as? String { return ("General study chat · cloud\n\n" + answer,[]) }
        var citations = [Row](), lines = [String]()
        for claim in reply?["claims"] as? [Row] ?? [] {
            guard let n = claim["source"] as? Int, n > 0, n <= picks.count,
                  let text = claim["answer"] as? String, let quote = claim["quote"] as? String,
                  picks[n-1].text.split(whereSeparator: { $0.isWhitespace }).joined(separator:" ").contains(quote) else { continue }
            let pick = picks[n-1], number = citations.count + 1
            citations.append(citation(pick.file,page:pick.page,quote:quote,number:number))
            lines.append(text + " [CITE:\(number)]")
        }
        if lines.isEmpty { return (absent,[]) }
        if files.count > 1 && isComparison(question) { noteMissing(files,citations:citations,lines:&lines) }
        return (lines.joined(separator:"\n\n"),citations)
    }
}
