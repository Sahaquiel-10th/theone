import Foundation
import Network

/// Static text assets only. No subprocess, directory listing, upload or public bind.
final class LocalPreview: @unchecked Sendable {
    private let queue = DispatchQueue(label: "one.static-preview")
    private var listener: NWListener?
    private var timer: DispatchSourceTimer?
    private var clients: [ObjectIdentifier: NWConnection] = [:]
    // Accessed only on queue, like listener and clients.
    private var startupReplied = false
    private var stopped = false
    private var address: String?
    private let verifiedDocument: String?
    private let files: MacLocalFiles
    private let entry: String
    private let prefix: String
    private let token = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
    private let present: @Sendable () -> Bool
    private let expires = Date().addingTimeInterval(30 * 60)

    init(root: String, entry: String, digest: String? = nil, present: @escaping @Sendable () -> Bool) throws {
        guard !entry.hasPrefix("/"), !entry.contains("\\"), !entry.split(separator: "/").contains(where: { $0 == ".." || $0.hasPrefix(".") }),
              ["html", "htm"].contains(URL(fileURLWithPath: entry).pathExtension.lowercased()) else { throw LocalFileFailure.message("请选择授权目录内的 HTML 相对路径") }
        self.files = try MacLocalFiles(root: root)
        let body = try files.read(entry)
        if let digest {
            guard ProposalFile.validated(entry), ProposalFile.digest(body)==digest else {throw LocalFileFailure.message("proposal_changed")}
            verifiedDocument=try ProposalFile.isolated(body)
        } else {verifiedDocument=nil}
        self.entry = URL(fileURLWithPath: entry).lastPathComponent
        let parts = entry.split(separator: "/").dropLast()
        self.prefix = parts.isEmpty ? "" : parts.joined(separator: "/") + "/"
        self.present = present
    }

    static func mime(_ path: String) -> String? {
        switch URL(fileURLWithPath: path).pathExtension.lowercased() {
        case "html", "htm": return "text/html; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "svg": return "image/svg+xml"
        default: return nil
        }
    }

    func start() async throws -> String {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<String, Error>) in
            queue.async { [self] in
                do {
                    guard present() else { throw LocalFileFailure.message("请插入当前 ONE Key") }
                    let parameters = NWParameters.tcp
                    parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
                    let server = try NWListener(using: parameters)
                    listener = server
                    server.stateUpdateHandler = { [weak self, weak server] state in
                        guard let self, let server else { return }
                        switch state {
                        case .ready:
                            guard !stopped else { server.cancel(); return }
                            guard !startupReplied, let port = server.port else { return }; startupReplied = true
                            let clock = DispatchSource.makeTimerSource(queue: queue)
                            clock.schedule(deadline: .now() + 2, repeating: 2)
                            clock.setEventHandler { [weak self] in if let self, !self.present() || Date() > self.expires { self.close() } }
                            timer = clock; clock.resume()
                            let name = entry.addingPercentEncoding(withAllowedCharacters: CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~"))!
                            let url = "http://127.0.0.1:\(port.rawValue)/\(token)/\(name)"
                            address = url
                            continuation.resume(returning: url)
                        case .failed(let error):
                            if !startupReplied { startupReplied = true; continuation.resume(throwing: error) }; close()
                        case .cancelled:
                            if !startupReplied { startupReplied = true; continuation.resume(throwing: LocalFileFailure.message("预览已停止")) }
                        default: break
                        }
                    }
                    server.newConnectionHandler = { [weak self, weak server] connection in
                        guard let self else { connection.cancel(); return }
                        // Listener cancellation is asynchronous. A callback
                        // already queued after stop must never reopen access.
                        guard !stopped else { connection.cancel(); return }
                        guard clients.count < 16 else { connection.cancel(); return }
                        clients[ObjectIdentifier(connection)] = connection
                        connection.start(queue: queue)
                        receive(connection, accumulated: Data(), port: server?.port?.rawValue ?? 0)
                        queue.asyncAfter(deadline: .now() + 5) { [self] in self.clients.removeValue(forKey: ObjectIdentifier(connection)); connection.cancel() }
                    }
                    server.start(queue: queue)
                    queue.asyncAfter(deadline: .now() + 10) { [weak self] in if self?.startupReplied == false { server.cancel() } }
                } catch { continuation.resume(throwing: error) }
            }
        }
    }

    private func receive(_ connection: NWConnection, accumulated: Data, port: UInt16) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: max(1, 8193 - accumulated.count)) { [self] data, _, complete, error in
            let bytes = accumulated + (data ?? Data())
            if bytes.count <= 8192 && !complete && error == nil && bytes.range(of: Data("\r\n\r\n".utf8)) == nil {
                receive(connection, accumulated: bytes, port: port); return
            }
            connection.send(content: reply(bytes, port: port), completion: .contentProcessed { [self] _ in clients.removeValue(forKey: ObjectIdentifier(connection)); connection.cancel() })
        }
    }

    private func reply(_ data: Data, port: UInt16) -> Data {
        func response(_ status: String, _ body: String = "", _ mime: String = "text/plain; charset=utf-8") -> Data {
            let bytes = Data(body.utf8)
            // FileReader and object URLs are local image sources, not network
            // permissions. Keep their allowance limited to images.
            let headers = "HTTP/1.1 \(status)\r\nContent-Type: \(mime)\r\nContent-Length: \(bytes.count)\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'\r\n\r\n"
            return Data(headers.utf8) + bytes
        }
        guard !stopped, present(), Date() <= expires else { close(); return response("403 Forbidden") }
        guard data.count <= 8192, let request = String(data: data, encoding: .utf8), request.contains("\r\n\r\n") else { return response("400 Bad Request") }
        let lines = request.components(separatedBy: "\r\n"), first = lines[0].split(separator: " ")
        guard first.count == 3, first[0] == "GET", first[2] == "HTTP/1.1" else { return response("405 Method Not Allowed") }
        let hosts = lines.filter { $0.lowercased().hasPrefix("host:") }
        guard hosts.count == 1, hosts[0].dropFirst(5).trimmingCharacters(in: .whitespaces) == "127.0.0.1:\(port)" else { return response("403 Forbidden") }
        let raw = String(first[1]).components(separatedBy: "?")[0]
        guard let path = raw.removingPercentEncoding, path.hasPrefix("/\(token)/") else { return response("404 Not Found") }
        let relative = String(path.dropFirst(token.count + 2))
        guard !relative.isEmpty, !relative.split(separator: "/").contains(where: { $0 == ".." || $0.hasPrefix(".") }), let mime = Self.mime(relative) else { return response("404 Not Found") }
        if let verifiedDocument {
            guard relative==entry else {return response("404 Not Found")}
            return response("200 OK",verifiedDocument,mime)
        }
        do { return response("200 OK", try files.read(prefix + relative), mime) }
        catch { return response("404 Not Found") }
    }

    private func close() {
        stopped = true; address = nil
        timer?.cancel(); timer = nil
        listener?.cancel(); listener = nil
        for client in clients.values { client.cancel() }; clients.removeAll()
    }
    func stop() { queue.sync { close() } }
    func currentURL() -> String? {
        queue.sync {
            if !present() || Date() > expires { close() }
            return stopped ? nil : address
        }
    }
}

/// Own previews independently of the WebSocket receive loop. Slow listener
/// startup or HTTP verification must never delay device challenge responses.
actor LocalPreviewManager {
    private var previews: [String: LocalPreview] = [:]
    private let verify: @Sendable (String) async throws -> Void
    init(verify: @escaping @Sendable (String) async throws -> Void = { url in
        var request = URLRequest(url: URL(string: url)!)
        request.timeoutInterval = 3
        let (_, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw LocalFileFailure.message("本机网页未通过访问验证") }
    }) { self.verify = verify }
    func stopAll() { for preview in previews.values { preview.stop() }; previews.removeAll() }
    func stop(_ taskId: String) { previews.removeValue(forKey: taskId)?.stop() }
    func status(_ taskId: String) -> String { previews[taskId]?.currentURL() ?? "" }
    func start(_ taskId: String, root: String, entry: String, digest: String? = nil, present: @escaping @Sendable () -> Bool) async throws -> String {
        let preview = try LocalPreview(root: root, entry: entry, digest:digest, present: present)
        stopAll()
        previews[taskId] = preview
        do {
            let url = try await preview.start()
            try await verify(url)
            guard previews[taskId] === preview, preview.currentURL() == url else { throw LocalFileFailure.message("预览已停止或已替换") }
            return url
        } catch {
            if previews[taskId] === preview { stop(taskId) } else { preview.stop() }
            throw error
        }
    }
}

// Inspect the requested static document entirely on the original Mac.
// No file URL, browser profile, page JavaScript or external requests.
import WebKit
import CryptoKit

enum ProposalFile {
    static func validated(_ path: String) -> Bool {
        path.range(of: #"^ONE-提案-[a-f0-9]{16}\.html$"#,options:.regularExpression) != nil
    }
    static func digest(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }
    static func body(root: String, path: String) throws -> String {
        guard validated(path), let text = try? MacLocalFiles(root: root).read(path), !text.isEmpty else {
            throw LocalFileFailure.message("proposal_missing")
        }
        return text
    }
    static let policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; connect-src 'none'"
    static func isolated(_ html: String) throws -> String {
        // Reject active content before even loading our isolated view. The CSP
        // also governs CSS, SVG subresources and browser preloads.
        let forbidden = #"(?i)<\s*(?:script|iframe|object|embed|base|link|frame|form|audio|video|source|portal)\b|<\s*meta\b[^>]*http-equiv|\s(?:srcset|ping|on[a-z]{3,})\s*=|@import\b"#
        guard html.range(of: forbidden,options:.regularExpression)==nil else { throw LocalFileFailure.message("proposal_content") }
        return "<!doctype html><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"\(policy)\">"+html
    }
}

@MainActor
enum ProposalReview {
    private static func evaluate(_ web: WKWebView, _ script: String) async throws -> Any {
        try await withCheckedThrowingContinuation { continuation in
            web.evaluateJavaScript(script, in: nil, in: .defaultClient) { result in
                continuation.resume(with: result)
            }
        }
    }

    private static let inspect = #"""
    (()=>{
      const body=document.body, root=document.documentElement;
      if(!document.title.trim() || !body?.querySelector('h1')?.innerText.trim() ||
         !document.querySelector('meta[name=viewport]') || body.innerText.trim().length<40 ||
         document.querySelector('script,iframe,object,form,base,link,embed') ||
         [...document.querySelectorAll('[src]')].some(i=>!/^data:image\/(?:jpeg|jpg|png|gif|webp);base64,/i.test(i.getAttribute('src'))) ||
         [...document.images].some(i=>!i.complete||!i.naturalWidth))return 'proposal_content';
      if(root.scrollWidth>innerWidth+2||body.scrollWidth>innerWidth+2||
         [...body.querySelectorAll('p,td,th,h1,h2,h3,li')].some(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2&&getComputedStyle(e).overflowX==='hidden'))return 'proposal_layout';
      const targets=[...document.querySelectorAll('[id]')].map(i=>i.id);
      if(new Set(targets).size!==targets.length)return 'proposal_links';
      for(const el of document.querySelectorAll('[href]')){
         const raw=el.getAttribute('href');
         if(!raw?.startsWith('#')||raw.length<2)return 'proposal_links';
         try{if(!document.getElementById(decodeURIComponent(raw.slice(1))))return 'proposal_links';}catch{return 'proposal_links'}
      }
      const groups=[...document.querySelectorAll('[data-one-total]')];
      const money=(node,cents)=>{
        if(!node||!/^-?\d+$/.test(cents)||!Number.isSafeInteger(+cents))return false;
        const raw=node.innerText.trim().replace(/^[¥￥]\s*/,'').replace(/元$/,'').trim();
        if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(raw))return false;
        return Math.round(Number(raw.replaceAll(',',''))*100)===+cents;
      };
      if(!groups.length&&/(?:总计|小计|合计|总价|共计)\s*[：:]?\s*[¥￥]?\s*\d/.test(body.innerText))return 'proposal_amount';
      if([...document.querySelectorAll('[data-one-cents],[data-one-sum]')].some(x=>!x.closest('[data-one-total]')))return 'proposal_amount';
      for(const g of groups){
        const parts=[...g.querySelectorAll('[data-one-cents]')],sum=g.dataset.oneTotal;
        if(!parts.length||g.querySelector('[data-one-total]')||g.querySelectorAll('[data-one-sum]').length!==1||
           !money(g.querySelector('[data-one-sum]'),sum)||parts.some(n=>!money(n,n.dataset.oneCents))||
           parts.reduce((v,n)=>v+BigInt(n.dataset.oneCents),0n)!==BigInt(sum))return 'proposal_amount';
      }
      const print=[...document.styleSheets].some(s=>[...s.cssRules].some(r=>r.media?.mediaText.includes('print')&&r.cssRules?.length));
      return print?JSON.stringify({title:document.title.trim(),count:groups.length}):'proposal_print';
    })()
    """#

    static func run(root: String,path: String) async throws -> String {
        let html = try ProposalFile.body(root: root, path:path)
        let page = try ProposalFile.isolated(html)
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.defaultWebpagePreferences.allowsContentJavaScript = false
        let web = WKWebView(frame: CGRect(x:0,y:0,width:1280,height:880),configuration:config)
        defer { web.stopLoading() }
        guard web.loadHTMLString(page,baseURL:nil) != nil else {throw LocalFileFailure.message("proposal_content")}
        var result: [String:Any] = [:]
        for width in [1280,390,320] {
            web.setFrameSize(NSSize(width:CGFloat(width),height:880))
            var ready = false
            for _ in 0..<100 {
                try await Task.sleep(nanoseconds: 50_000_000)
                if !web.isLoading, let complete = try? await evaluate(web, "document.readyState==='complete' && !!document.body && innerWidth===\(width)") as? Bool, complete {
                    ready = true; break
                }
            }
            guard ready, let value = try await evaluate(web, inspect) as? String else {throw LocalFileFailure.message("proposal_layout")}
            if value.hasPrefix("proposal_") { throw LocalFileFailure.message(value) }
            guard let report = try JSONSerialization.jsonObject(with: Data(value.utf8)) as? [String:Any],
                  let title=report["title"] as? String, let groups=report["count"] as? Int else { throw LocalFileFailure.message("proposal_content") }
            result=["title":title,"path":path,"digest":ProposalFile.digest(html),"layout":true,"links":true,"amountGroups":groups]
        }
        web.setFrameSize(NSSize(width:794,height:1123))
        // Render the print stylesheet in an isolated world before creating
        // the PDF. The bytes are discarded on this device.
        let printReady = try await evaluate(web, #"""
          (()=>{
             for(const s of document.styleSheets)for(const r of s.cssRules)
               if(r.media?.mediaText.includes("print"))r.media.mediaText="all";
             return document.body.innerText.trim().length>=40&&document.documentElement.scrollWidth<=796;
          })()
        """#)
        guard printReady as? Bool == true, let pdf=try? await web.pdf(configuration: WKPDFConfiguration()),pdf.count>300 else { throw LocalFileFailure.message("proposal_print") }
        guard try ProposalFile.body(root:root,path:path)==html else {throw LocalFileFailure.message("proposal_changed")}
        result["print"]=true
        return String(decoding: try JSONSerialization.data(withJSONObject:result),as:UTF8.self)
    }
}
