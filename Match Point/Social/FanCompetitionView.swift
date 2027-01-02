import SwiftUI

/// Competitive data is fetched only from the authenticated backend. Local
/// predictions and personal web Bingo remain recreational and are not imported.
struct FanCompetitionView: View {
    struct Question: Decodable, Identifiable {
        let id: String
        let label: String
        let difficulty: String?
        let options: [String]?
        let points: Int
    }
    struct Rules: Decodable {
        let questions: [Question]
        let lineBonus: Int?
        let fullBonus: Int?
    }
    struct Contest: Decodable, Identifiable {
        let id: String
        let season: Int
        let kind: String
        let tour: String
        let edition: String
        let startsOn: String
        let locksAt: String
        let locked: Bool?
        let rules: Rules
    }
    struct Score: Decodable, Identifiable {
        var id: Int { rank }
        let rank: Int
        let displayName: String
        let points: Int
        let isCurrentUser: Bool
    }
    struct ContestResponse: Decodable { let contests: [Contest] }
    struct LeaderResponse: Decodable { let leaderboard: [Score]; let authoritative: Bool }
    struct SubmissionResponse: Decodable {
        struct Submission: Decodable {
            let version: Int
            let choices: Choice
            let locked: Bool?
            let outcomes: [String: String]?
            let points: Int?
        }
        let submission: Submission?
    }
    struct AccountResponse: Decodable {
        struct User: Decodable { let competitiveEligible: Bool }
        let user: User
    }
    struct VerificationResponse: Decodable {
        struct Result: Decodable { let verified: Bool }
        let result: Result
    }
    struct VerificationRequest: Encodable { let code: String }
    struct RecapResponse: Decodable {
        struct Recap: Decodable {
            let season: Int
            let points: Int
            let rank: Int?
            let awards: Int
            let entries: Int
            let authoritative: Bool
        }
        let recap: Recap
    }
    enum Choice: Codable {
        case prediction([String: String])
        case bingo([String?])
        init(from decoder: Decoder) throws {
            let value = try decoder.singleValueContainer()
            if let board = try? value.decode([String?].self) {
                self = .bingo(board)
            } else {
                self = .prediction(try value.decode([String: String].self))
            }
        }
        func encode(to encoder: Encoder) throws {
            var value = encoder.singleValueContainer()
            switch self {
            case .prediction(let picks): try value.encode(picks)
            case .bingo(let board): try value.encode(board)
            }
        }
    }
    struct SaveRequest: Encodable {
        let version: Int
        let choices: Choice
    }
    private struct APIError: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }

    @State private var season = Calendar.current.component(.year, from: .now)
    @State private var contests: [Contest] = []
    @State private var scores: [Score] = []
    @State private var contest: Contest?
    @State private var picks: [String: String] = [:]
    @State private var board: [String] = Array(repeating: "", count: 24)
    @State private var version = 0
    @State private var errorMessage: String?
    @State private var status: String?
    @State private var busy = false
    @State private var editorReady = false
    @State private var eligible = false
    @State private var accountLoaded = false
    @State private var verificationRequested = false
    @State private var verificationCode = ""
    @State private var savedChoices: Choice?
    @State private var submissionLocked = false
    @State private var outcomes: [String: String] = [:]
    @State private var confirmedPoints: Int?
    @State private var recap: RecapResponse.Recap?

    private var locked: Bool {
        if submissionLocked || contest?.locked == true { return true }
        guard let deadline = contest?.locksAt else { return true }
        let precise = ISO8601DateFormatter()
        precise.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let date = precise.date(from: deadline) ?? ISO8601DateFormatter().date(from: deadline) else { return true }
        return date <= Date()
    }

    private func shareText(_ item: Contest, choices: Choice) -> String {
        let labels = Dictionary(uniqueKeysWithValues: item.rules.questions.map { ($0.id, $0.label) })
        var lines = ["Match Time · \(item.edition) · \(item.tour)"]
        switch choices {
        case .prediction(let values):
            lines += item.rules.questions.compactMap { q in values[q.id].map { "\(q.label): \($0)" } }
        case .bingo(let values):
            lines += values.enumerated().map { index, value in
                "\(index + 1). " + (value.map { labels[$0] ?? $0 } ?? "Livre")
            }
        }
        if let confirmedPoints { lines.append("Pontos confirmados: \(confirmedPoints)") }
        return lines.joined(separator: "\n")
    }

    var body: some View {
        List {
            Section("Temporada") {
                Stepper(String(season), value: $season, in: 2000...2200).disabled(busy)
                if busy { ProgressView() }
                if let errorMessage { Text(errorMessage).foregroundStyle(.orange) }
                if let status { Text(status).foregroundStyle(.secondary) }
            }
            if accountLoaded && !eligible {
                Section("Verificação de conta") {
                    Text("Confirme seu e-mail para participar das competições.")
                    Button("Enviar código") { Task { await verifyEmail(confirm: false) } }.disabled(busy)
                    if verificationRequested {
                        TextField("Código de oito caracteres", text: $verificationCode)
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                        Button("Confirmar código") { Task { await verifyEmail(confirm: true) } }
                            .disabled(busy || verificationCode.count != 8)
                    }
                }
            }
            Section("Competições publicadas") {
                if contests.isEmpty && !busy { Text("Nenhuma competição confirmada nesta temporada.") }
                ForEach(contests) { item in
                    Button {
                        Task { await select(item) }
                    } label: {
                        VStack(alignment: .leading) {
                            Text("\(item.edition) · \(item.tour)")
                            Text(item.kind == "bingo" ? "Tennis Bingo" : "Predictions")
                                .font(.caption)
                            Text(item.locked == true ? "Encerrada" : "Prazo: \(item.locksAt)").font(.caption2)
                        }
                    }
                    .disabled(busy)
                }
            }
            if let contest, editorReady {
                Section("Sua participação") {
                    if locked { Text("Prazo encerrado. Participação somente para consulta.").foregroundStyle(.secondary) }
                    if let confirmedPoints { Text("Pontos confirmados: \(confirmedPoints)").font(.headline) }
                    Group {
                    if contest.kind == "bingo" {
                        Button("Surprise Me") {
                            board = Array(contest.rules.questions.shuffled().prefix(24).map(\.id))
                        }
                        Text("O centro da cartela é livre. Escolha 24 acontecimentos distintos.")
                            .font(.caption)
                        ForEach(0..<24, id: \.self) { index in
                            Picker("Quadrado \(index < 12 ? index + 1 : index + 2)", selection: $board[index]) {
                                Text("Escolher").tag("")
                                ForEach(contest.rules.questions) { q in
                                    Text("\(q.label) · \(q.difficulty ?? "")").tag(q.id)
                                }
                            }
                        }
                    } else {
                        ForEach(contest.rules.questions) { q in
                            Picker(q.label, selection: Binding(get: { picks[q.id] ?? "" }, set: { picks[q.id] = $0 })) {
                                Text("Escolher").tag("")
                                ForEach(q.options ?? [], id: \.self) { option in Text(option).tag(option) }
                            }
                        }
                    }
                    }
                    .disabled(busy || locked || !eligible)
                    if !locked {
                        Button("Salvar participação") { Task { await save(contest) } }
                            .disabled(busy || !eligible)
                    }
                    if (submissionLocked || contest.locked == true), let savedChoices {
                        ShareLink(item: shareText(contest, choices: savedChoices)) {
                            Label("Compartilhar participação confirmada", systemImage: "square.and.arrow.up")
                        }
                    }
                    if !outcomes.isEmpty {
                        ForEach(contest.rules.questions.filter { outcomes[$0.id] != nil }) { question in
                            LabeledContent(question.label, value: outcomes[question.id] ?? "")
                        }
                    }
                    Text("O servidor valida o prazo e os pontos. Marcações locais não contam para a competição.")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            if let recap, recap.authoritative {
                Section("Resumo competitivo da temporada") {
                    LabeledContent("Pontos confirmados", value: String(recap.points))
                    LabeledContent("Posição", value: recap.rank.map { "#\($0)" } ?? "Sem classificação")
                    LabeledContent("Participações", value: String(recap.entries))
                    LabeledContent("Pontuações válidas", value: String(recap.awards))
                }
            }
            Section("Ranking competitivo anual") {
                if scores.isEmpty { Text("Sem pontuações confirmadas.") }
                ForEach(scores) { score in
                    HStack {
                        Text("#\(score.rank)")
                        Text(score.displayName)
                        if score.isCurrentUser { Text("Você").font(.caption).foregroundStyle(.secondary) }
                        Spacer()
                        Text("\(score.points) pts").monospacedDigit()
                    }
                }
            }
        }
        .navigationTitle("Fan Zone")
        .task(id: season) { await load() }
        .refreshable { await load() }
    }

    @MainActor private func request<T: Decodable>(_ path: String, body: Data? = nil, authenticated: Bool = true) async throws -> T {
        guard let base = AccountAuthService.competitionBaseURL,
              var url = URLComponents(url: base, resolvingAgainstBaseURL: false) else {
            throw APIError(message:"Backend de conta indisponível.")
        }
        let parts = path.split(separator:"?", maxSplits:1)
        url.path = path.hasPrefix("/auth/") ? String(parts[0]) : "/fan-zone/v1/" + String(parts[0])
        url.query = parts.count == 2 ? String(parts[1]) : nil
        guard let endpoint = url.url else { throw APIError(message:"Endpoint inválido.") }
        var request = URLRequest(url:endpoint, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        request.setValue("application/json", forHTTPHeaderField:"Accept")
        if authenticated {
            guard let authorization = AccountAuthService.sessionAuthorization(for:endpoint) else {
                throw APIError(message:"Entre novamente na sua conta Match Time para participar.")
            }
            request.setValue(authorization, forHTTPHeaderField:"Authorization")
        }
        if let body {
            request.httpMethod = "POST"
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField:"Content-Type")
        }
        let (data, response) = try await URLSession.shared.data(for:request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let message = (try? JSONSerialization.jsonObject(with:data) as? [String:Any])?["error"] as? String
            throw APIError(message:message ?? "Não foi possível acessar a competição.")
        }
        return try JSONDecoder().decode(T.self, from:data)
    }

    @MainActor private func load() async {
        guard !busy else { return }
        let selected = season
        busy = true; errorMessage = nil; status = nil; contest = nil; editorReady = false
        contests = []; scores = []; recap = nil; eligible = false; accountLoaded = false
        verificationRequested = false; verificationCode = ""
        defer { busy = false }
        do {
            let response: ContestResponse = try await request("contests?season=\(selected)", authenticated:false)
            guard selected == season else { return }
            contests = response.contests
            let account: AccountResponse = try await request("/auth/me")
            guard selected == season else { return }
            eligible = account.user.competitiveEligible
            accountLoaded = true
            let leaderboard: LeaderResponse = try await request("leaderboard?season=\(selected)")
            guard selected == season else { return }
            scores = leaderboard.authoritative ? leaderboard.leaderboard : []
            let recapResponse: RecapResponse = try await request("recap?season=\(selected)")
            guard selected == season else { return }
            recap = recapResponse.recap
        } catch { if selected == season { errorMessage = error.localizedDescription } }
    }

    @MainActor private func select(_ item: Contest) async {
        busy = true; errorMessage = nil; status = nil; editorReady = false
        contest = item; version = 0; picks = [:]; board = Array(repeating:"", count:24)
        savedChoices = nil; submissionLocked = false; outcomes = [:]; confirmedPoints = nil
        defer { busy = false }
        do {
            let response: SubmissionResponse = try await request("contests/\(item.id)/submission")
            guard contest?.id == item.id else { return }
            if let submission = response.submission {
                version = submission.version
                savedChoices = submission.choices
                submissionLocked = submission.locked ?? false
                outcomes = submission.outcomes ?? [:]
                confirmedPoints = submission.locked == true ? submission.points : nil
                switch submission.choices {
                case .prediction(let values): picks = values
                case .bingo(let values):
                    guard values.count == 25, values[12] == nil else { throw APIError(message:"Cartela inválida.") }
                    board = values.compactMap { $0 }
                    guard board.count == 24 else { throw APIError(message:"Cartela incompleta.") }
                }
            }
            editorReady = true
        } catch { errorMessage = error.localizedDescription }
    }

    @MainActor private func verifyEmail(confirm: Bool) async {
        busy = true; errorMessage = nil; status = nil
        defer { busy = false }
        do {
            let payload = confirm ? try JSONEncoder().encode(VerificationRequest(code: verificationCode)) : Data("{}".utf8)
            let path = confirm ? "/auth/email/verification/confirm" : "/auth/email/verification/request"
            let response: VerificationResponse = try await request(path, body: payload)
            eligible = response.result.verified
            verificationRequested = !eligible
            if eligible { verificationCode = ""; status = "Conta verificada." }
            else { status = "Confira seu e-mail." }
        } catch { errorMessage = error.localizedDescription }
    }

    @MainActor private func save(_ item: Contest) async {
        guard eligible, !locked else { return }
        busy = true; status = nil; errorMessage = nil
        defer { busy = false }
        do {
            let choices: Choice
            if item.kind == "bingo" {
                guard !board.contains(""), Set(board).count == 24 else { throw APIError(message:"Escolha 24 acontecimentos distintos.") }
                var values = board.map { Optional($0) }; values.insert(nil, at:12)
                choices = .bingo(values)
            } else {
                guard item.rules.questions.allSatisfy({ !(picks[$0.id] ?? "").isEmpty }) else { throw APIError(message:"Complete todas as previsões.") }
                choices = .prediction(picks)
            }
            let data = try JSONEncoder().encode(SaveRequest(version:version, choices:choices))
            let response: SubmissionResponse = try await request("contests/\(item.id)/submission",body:data)
            guard let submission = response.submission else { throw APIError(message:"Participação não confirmada.") }
            guard contest?.id == item.id else { return }
            version = submission.version
            savedChoices = submission.choices
            submissionLocked = submission.locked ?? false
            status = "Participação salva pelo servidor."
            let refreshed: RecapResponse = try await request("recap?season=\(season)")
            recap = refreshed.recap
        } catch { errorMessage = error.localizedDescription }
    }
}
