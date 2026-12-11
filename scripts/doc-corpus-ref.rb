# Reference HTML for the AsciiDoc corpus from Ruby Asciidoctor, with the options Omnitext uses.
require 'asciidoctor'
require 'fileutils'
src, out = ARGV
Dir.glob(File.join(src, '**', '*.adoc')).sort.each do |f|
  next unless File.file?(f)
  begin
    html = Asciidoctor.convert(File.read(f, encoding: 'utf-8'), safe: :secure, standalone: false,
      attributes: { 'showtitle' => '', 'source-highlighter' => nil, 'icons' => nil })
  rescue => e
    html = "<!-- ERROR #{e.class}: #{e.message} -->"
  end
  dest = File.join(out, f.sub(src + '/', '') + '.html')
  FileUtils.mkdir_p(File.dirname(dest))
  File.write(dest, html)
end
puts "Reference: Asciidoctor #{Asciidoctor::VERSION}"
