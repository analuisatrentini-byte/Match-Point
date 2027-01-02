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
        }
        let submission: Submission?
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

    var body: some View {
        List {
            Section("Temporada") {
                Stepper(String(season), value: $season, in: 2000...2200)
                if busy { ProgressView() }
                if let errorMessage { Text(errorMessage).foregroundStyle(.orange) }
                if let status { Text(status).foregroundStyle(.secondary) }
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
                            Text("Prazo: \(item.locksAt)").font(.caption2)
                        }
                    }
                    .disabled(busy)
                }
            }
            if let contest, editorReady {
                Section("Sua participação") {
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
                    Button("Salvar participação") { Task { await save(contest) } }
                        .disabled(busy)
                    Text("O servidor valida o prazo e os pontos. Marcações locais não contam para a competição.")
                        .font(.caption).foregroundStyle(.secondary)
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
        url.path = "/fan-zone/v1/" + String(parts[0])
        url.query = parts.count == 2 ? String(parts[1]) : nil
        guard let endpoint = url.url else { throw APIError(message:"Endpoint inválido.") }
        var request = URLRequest(url:endpoint)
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
        let selected = season
        busy = true; errorMessage = nil; status = nil; contest = nil; editorReady = false
        contests = []; scores = []
        defer { busy = false }
        do {
            let response: ContestResponse = try await request("contests?season=\(selected)", authenticated:false)
            guard selected == season else { return }
            contests = response.contests
            let leaderboard: LeaderResponse = try await request("leaderboard?season=\(selected)")
            guard selected == season else { return }
            scores = leaderboard.authoritative ? leaderboard.leaderboard : []
        } catch { if selected == season { errorMessage = error.localizedDescription } }
    }

    @MainActor private func select(_ item: Contest) async {
        busy = true; errorMessage = nil; status = nil; editorReady = false
        contest = item; version = 0; picks = [:]; board = Array(repeating:"", count:24)
        defer { busy = false }
        do {
            let response: SubmissionResponse = try await request("contests/\(item.id)/submission")
            guard contest?.id == item.id else { return }
            if let submission = response.submission {
                version = submission.version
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

    @MainActor private func save(_ item: Contest) async {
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
            status = "Participação salva pelo servidor."
        } catch { errorMessage = error.localizedDescription }
    }
}
