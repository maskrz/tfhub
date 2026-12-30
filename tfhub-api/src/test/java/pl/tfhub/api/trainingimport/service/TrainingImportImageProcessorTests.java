package pl.tfhub.api.trainingimport.service;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.util.unit.DataSize;
import pl.tfhub.api.trainingimport.config.TrainingImportProperties;
import pl.tfhub.api.trainingimport.exception.InvalidTrainingImportUploadException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class TrainingImportImageProcessorTests {

	private TrainingImportProperties properties;
	private TrainingImportImageProcessor imageProcessor;

	@BeforeEach
	void setUp() {
		properties = new TrainingImportProperties();
		imageProcessor = new TrainingImportImageProcessor(properties);
	}

	@Test
	void convertsSupportedPngToJpegAtMaximumOptimizedEdge() throws IOException {
		MockMultipartFile upload = createUpload("photo.png", "image/png", "png", 3000, 1000);

		OptimizedTrainingImage optimized = imageProcessor.optimize(upload);
		BufferedImage decoded = ImageIO.read(new java.io.ByteArrayInputStream(optimized.contents()));

		assertNotNull(decoded);
		assertEquals(2560, optimized.width());
		assertEquals(853, optimized.height());
		assertEquals(2560, decoded.getWidth());
		assertTrue(optimized.sha256().matches("[0-9a-f]{64}"));
		assertEquals("photo.png", optimized.originalFilename());
	}

	@Test
	void acceptsSupportedJpegWithoutUpscalingAndSanitizesClientFilename() throws IOException {
		MockMultipartFile upload = createUpload(
				"C:\\private\\folder\\sheet.jpg", "image/jpeg", "jpeg", 320, 200);

		OptimizedTrainingImage optimized = imageProcessor.optimize(upload);

		assertEquals(320, optimized.width());
		assertEquals(200, optimized.height());
		assertEquals("sheet.jpg", optimized.originalFilename());
		assertNotNull(ImageIO.read(new java.io.ByteArrayInputStream(optimized.contents())));
	}

	@Test
	void rejectsUnsupportedImageFormat() throws IOException {
		MockMultipartFile upload = createUpload("photo.bmp", "image/bmp", "bmp", 100, 100);

		assertThrows(InvalidTrainingImportUploadException.class, () -> imageProcessor.optimize(upload));
	}

	@Test
	void rejectsMimeMismatchCorruptedContentAndEmptyFiles() throws IOException {
		MockMultipartFile pngDeclaredAsJpeg = createUpload("photo.png", "image/jpeg", "png", 100, 100);
		MockMultipartFile corrupted = new MockMultipartFile("image", "bad.png", "image/png", new byte[] {1, 2, 3});
		MockMultipartFile empty = new MockMultipartFile("image", "empty.png", "image/png", new byte[0]);

		assertThrows(
				InvalidTrainingImportUploadException.class,
				() -> imageProcessor.optimize(pngDeclaredAsJpeg));
		assertThrows(InvalidTrainingImportUploadException.class, () -> imageProcessor.optimize(corrupted));
		assertThrows(InvalidTrainingImportUploadException.class, () -> imageProcessor.optimize(empty));
	}

	@Test
	void rejectsOversizedFilesAndImageDimensions() throws IOException {
		properties.setMaxUploadSize(DataSize.ofBytes(1));
		MockMultipartFile oversized = createUpload("photo.png", "image/png", "png", 100, 100);
		assertThrows(InvalidTrainingImportUploadException.class, () -> imageProcessor.optimize(oversized));

		properties.setMaxUploadSize(DataSize.ofMegabytes(15));
		properties.setMaxImageWidth(100);
		MockMultipartFile excessiveWidth = createUpload("large.png", "image/png", "png", 101, 100);
		assertThrows(InvalidTrainingImportUploadException.class, () -> imageProcessor.optimize(excessiveWidth));

		properties.setMaxImageWidth(8000);
		properties.setMaxImagePixels(10_000);
		MockMultipartFile excessivePixels = createUpload("large.png", "image/png", "png", 101, 100);
		assertThrows(InvalidTrainingImportUploadException.class, () -> imageProcessor.optimize(excessivePixels));
	}

	@org.junit.jupiter.params.ParameterizedTest
	@org.junit.jupiter.params.provider.CsvSource({
			"1,0,0,40,20", "2,1,0,40,20", "3,1,1,40,20", "4,0,1,40,20",
			"5,0,0,20,40", "6,1,0,20,40", "7,1,1,20,40", "8,0,1,20,40"})
	void turnsPhotosUprightAccordingToTheirExifOrientation(
			int orientation, int right, int bottom, int width, int height) throws IOException {
		// The stored picture is black only in its top-left corner.
		BufferedImage image = new BufferedImage(40, 20, BufferedImage.TYPE_INT_RGB);
		Graphics2D graphics = image.createGraphics();
		graphics.setColor(Color.WHITE);
		graphics.fillRect(0, 0, 40, 20);
		graphics.setColor(Color.BLACK);
		graphics.fillRect(0, 0, 10, 10);
		graphics.dispose();
		ByteArrayOutputStream encoded = new ByteArrayOutputStream();
		ImageIO.write(image, "jpeg", encoded);
		for (boolean littleEndian : new boolean[] {true, false}) {
			MockMultipartFile upload = new MockMultipartFile("image", "phone.jpg", "image/jpeg",
					withOrientation(encoded.toByteArray(), orientation, littleEndian));

			OptimizedTrainingImage optimized = imageProcessor.optimize(upload);

			BufferedImage result = ImageIO.read(new java.io.ByteArrayInputStream(optimized.contents()));
			assertEquals(width, optimized.width());
			assertEquals(height, optimized.height());
			for (int x = 0; x <= 1; x++) {
				for (int y = 0; y <= 1; y++) {
					int red = new Color(result.getRGB(x == 0 ? 3 : width - 4, y == 0 ? 3 : height - 4)).getRed();
					assertEquals(x == right && y == bottom, red < 128, "corner " + x + "," + y);
				}
			}
		}
	}

	@Test
	void ignoresDamagedExifData() throws IOException {
		byte[] jpeg = createUpload("sheet.jpg", "image/jpeg", "jpeg", 40, 20).getBytes();
		byte[] damaged = withOrientation(jpeg, 6, false);
		damaged[2 + 4 + 6 + 4] = 0x7f;
		assertEquals(1, ExifOrientation.read(damaged));
		assertEquals(1, ExifOrientation.read(new byte[] {(byte) 0xff, (byte) 0xd8, (byte) 0xff}));
		assertEquals(6, ExifOrientation.read(withOrientation(jpeg, 6, false)));
	}

	private byte[] withOrientation(byte[] jpeg, int orientation, boolean littleEndian) {
		java.nio.ByteBuffer tiff = java.nio.ByteBuffer.allocate(26)
				.order(littleEndian ? java.nio.ByteOrder.LITTLE_ENDIAN : java.nio.ByteOrder.BIG_ENDIAN);
		tiff.putShort((short) (littleEndian ? 0x4949 : 0x4d4d)).putShort((short) 42).putInt(8)
				.putShort((short) 1)
				.putShort((short) 0x0112).putShort((short) 3).putInt(1).putShort((short) orientation).putShort((short) 0)
				.putInt(0);
		java.nio.ByteBuffer result = java.nio.ByteBuffer.allocate(jpeg.length + 36);
		result.put(jpeg, 0, 2).putShort((short) 0xffe1).putShort((short) 34)
				.put(new byte[] {'E', 'x', 'i', 'f', 0, 0}).put(tiff.array())
				.put(jpeg, 2, jpeg.length - 2);
		return result.array();
	}

	private MockMultipartFile createUpload(
			String filename,
			String mediaType,
			String format,
			int width,
			int height) throws IOException {
		BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
		Graphics2D graphics = image.createGraphics();
		try {
			graphics.setColor(Color.WHITE);
			graphics.fillRect(0, 0, width, height);
			graphics.setColor(Color.BLACK);
			graphics.drawLine(0, 0, width - 1, height - 1);
		} finally {
			graphics.dispose();
		}
		ByteArrayOutputStream bytes = new ByteArrayOutputStream();
		ImageIO.write(image, format, bytes);
		return new MockMultipartFile("image", filename, mediaType, bytes.toByteArray());
	}
}
