# Archive fixtures

Small archives for `libarchive.test.ts`, which covers the formats fflate cannot read.
Each holds the same two files, so a test can assert the same contents whatever the
container:

```
note.txt      "hello from an archive\n"
src/data.json '{"n":1}\n'
```

| File | What it exercises |
| --- | --- |
| `sample.7z` | 7z, several entries including one in a subdirectory |
| `sample.tar.xz` | a tar wrapped in xz: entry names come from the tar inside |
| `sample.tar.bz2` | the same for bzip2 |
| `note.txt.xz` | a bare xz of a single file, which carries no name of its own |
| `note.txt.bz2` | the same for bzip2 |
| `big.txt.xz` | a lone xz whose contents are larger than one decoder chunk |

The lone-file ones do not go through libarchive at all: it will not read a lone compressed file
(see `core/decompress-one.ts`), so those unwrap through a decompressor and take their name
from the caller.

Regenerate with `xz`, `bzip2`, `tar` and any `7za` (the 7z one was made with the binary
from the `7zip-bin` npm package, since macOS ships no 7z tool):

```sh
mkdir -p fx/src && printf 'hello from an archive\n' > fx/note.txt && printf '{"n":1}\n' > fx/src/data.json
cd fx
7za a ../sample.7z note.txt src
tar -cf - note.txt src | xz -9   > ../sample.tar.xz
tar -cf - note.txt src | bzip2 -9 > ../sample.tar.bz2
xz -9 -c note.txt    > ../note.txt.xz
# big.txt.xz: 4000 numbered lines, so the decoder has to emit several chunks
python3 -c 'open("big.txt","wb").write(b"".join(b"line %06d: the quick brown fox jumps over the lazy dog\n" % i for i in range(4000)))'
xz -9 -c big.txt     > ../big.txt.xz
bzip2 -9 -c note.txt > ../note.txt.bz2
```

**There is deliberately no RAR fixture.** RAR extraction is free, but *creating* one needs
the proprietary `rar` tool, and no free encoder exists. So the RAR path is covered as far
as it honestly can be, by its signature, and the extraction itself is not. Adding a real
`.rar` here later would close that gap.

Password-protected archives, all with the password `open sesame`, made by 7-Zip (the zips
also by Info-ZIP). They hold `inner.txt` ("hello inside zip\n"), the zips also `doc.txt`:

| File | What it exercises |
| --- | --- |
| `locked-zipcrypto.zip` | a zip with the old ZipCrypto encryption |
| `locked-aes.zip` | a zip with AES-256 encryption |
| `locked.7z` | a 7z whose contents are encrypted, names visible |
| `locked-names.7z` | a 7z whose list of files is encrypted too |
