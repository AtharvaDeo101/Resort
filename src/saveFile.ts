/** Puts a file in the Downloads folder, or wherever this browser keeps them. */
export function saveFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // The browser needs the address a little longer than the click
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
