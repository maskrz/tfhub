package pl.tfhub.api.trainingimport.service;

import java.awt.geom.AffineTransform;
import java.nio.BufferUnderflowException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** Reads the orientation tag that phones store in JPEG photos instead of rotating the pixels. */
final class ExifOrientation {

	private static final int NORMAL = 1;
	private static final int ORIENTATION_TAG = 0x0112;
	private static final int EXIF_HEADER = 0x45786966;

	private ExifOrientation() {
	}

	/** Returns a value from 1 to 8; 1 (no change) when the tag is missing or unreadable. */
	static int read(byte[] jpeg) {
		try {
			ByteBuffer data = ByteBuffer.wrap(jpeg);
			if ((data.getShort() & 0xffff) != 0xffd8) {
				return NORMAL;
			}
			while (data.remaining() > 4) {
				int marker = data.getShort() & 0xffff;
				int length = data.getShort() & 0xffff;
				if (marker < 0xff01 || marker == 0xffda || length < 2) {
					return NORMAL;
				}
				int next = data.position() + length - 2;
				if (marker == 0xffe1 && length >= 16 && data.getInt(data.position()) == EXIF_HEADER) {
					data.position(data.position() + 6).limit(next);
					return readTiff(data.slice());
				}
				data.position(next);
			}
			return NORMAL;
		} catch (BufferUnderflowException | IllegalArgumentException | IndexOutOfBoundsException exception) {
			return NORMAL;
		}
	}

	private static int readTiff(ByteBuffer tiff) {
		tiff.order(tiff.getShort(0) == 0x4949 ? ByteOrder.LITTLE_ENDIAN : ByteOrder.BIG_ENDIAN);
		int directory = tiff.getInt(4);
		int entries = tiff.getShort(directory) & 0xffff;
		for (int index = 0; index < entries; index++) {
			int entry = directory + 2 + index * 12;
			if ((tiff.getShort(entry) & 0xffff) == ORIENTATION_TAG) {
				int orientation = tiff.getShort(entry + 8) & 0xffff;
				return orientation >= 1 && orientation <= 8 ? orientation : NORMAL;
			}
		}
		return NORMAL;
	}

	static boolean swapsDimensions(int orientation) {
		return orientation >= 5;
	}

	/** Maps a stored image of the given size to the upright one. */
	static AffineTransform transform(int orientation, double width, double height) {
		return switch (orientation) {
			case 2 -> new AffineTransform(-1, 0, 0, 1, width, 0);
			case 3 -> new AffineTransform(-1, 0, 0, -1, width, height);
			case 4 -> new AffineTransform(1, 0, 0, -1, 0, height);
			case 5 -> new AffineTransform(0, 1, 1, 0, 0, 0);
			case 6 -> new AffineTransform(0, 1, -1, 0, height, 0);
			case 7 -> new AffineTransform(0, -1, -1, 0, height, width);
			case 8 -> new AffineTransform(0, -1, 1, 0, 0, width);
			default -> new AffineTransform();
		};
	}
}
