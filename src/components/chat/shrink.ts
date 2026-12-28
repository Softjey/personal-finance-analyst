/**
 * A camera photo can be larger than the model takes (7.5 MB) while still under our 10 MB per file: the
 * browser redraws such a one smaller, upright, before sending it. Anything else is sent as it is.
 */
const LARGEST = 7_500_000;
/** The long side the model sees at most; more pixels add nothing. */
const SIDE = 2576;

export const shrinkPicture = async (file: File): Promise<File> => {
  if (file.size <= LARGEST || !/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    return blob ? new File([blob], file.name, { type: "image/jpeg" }) : file;
  } catch {
    // The server says what is wrong with it.
    return file;
  }
};
