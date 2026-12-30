import Foundation
import Vision
import AppKit

let args = CommandLine.arguments
let baseReports = URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent("deep_reports")
let deepRoot = args.count > 1 ? baseReports.appendingPathComponent(args[1]) : baseReports
let fm = FileManager.default
let subdirs = (try? fm.contentsOfDirectory(at: deepRoot, includingPropertiesForKeys: nil)) ?? []

var imagePaths: [String] = []
for dir in subdirs {
    let jsonUrl = dir.appendingPathComponent("deep_scan.json")
    guard let data = try? Data(contentsOf: jsonUrl),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let ads = obj["ads"] as? [[String: Any]] else { continue }
    for ad in ads {
        if let rel = ad["creativeRelPath"] as? String, !rel.isEmpty {
            imagePaths.append(rel)
        }
    }
}

let outUrl = deepRoot.appendingPathComponent("all_deep_ocr.json")
var results: [String: String] = [:]
if let prevData = try? Data(contentsOf: outUrl),
   let prevObj = try? JSONSerialization.jsonObject(with: prevData) as? [String: String] {
    results = prevObj
}

let uniquePaths = Array(Set(imagePaths)).filter { results[$0] == nil }.sorted()
print("Mevcut OCR: \(results.count) | Yeni okunacak görsel: \(uniquePaths.count)")

let lock = NSLock()
var doneCount = 0

func recognizeText(at imagePath: String) -> String {
    guard let nsImage = NSImage(contentsOfFile: imagePath),
          let cgImage = nsImage.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        return ""
    }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["tr-TR", "en-US"]
    request.usesLanguageCorrection = true

    let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
    do {
        try handler.perform([request])
        let observations = request.results ?? []
        return observations.compactMap { $0.topCandidates(1).first?.string }.joined(separator: " | ")
    } catch {
        return ""
    }
}

DispatchQueue.concurrentPerform(iterations: uniquePaths.count) { i in
    let p = uniquePaths[i]
    let text = recognizeText(at: p)
    lock.lock()
    results[p] = text
    doneCount += 1
    if doneCount % 100 == 0 || doneCount == uniquePaths.count {
        print("OCR ilerleme: \(doneCount) / \(uniquePaths.count)")
    }
    lock.unlock()
}

let outData = try JSONSerialization.data(withJSONObject: results, options: [.prettyPrinted, .sortedKeys])
try outData.write(to: outUrl)
print("OCR tamamlandı -> \(outUrl.path)")
