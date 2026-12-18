// The words in a PDF, and its page count on the first line: swift pdftext.swift <file.pdf>
import PDFKit
let doc = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1]))!
print("pages: \(doc.pageCount)")
print(doc.string ?? "")
