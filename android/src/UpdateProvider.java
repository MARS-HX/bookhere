package local.bookhere.mobile;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

public final class UpdateProvider extends ContentProvider {
    static Uri uri(String packageName) {
        return Uri.parse("content://" + packageName + ".updates/" + UpdateDownload.FILE);
    }

    @Override public boolean onCreate() { return true; }

    private File file(Uri uri) {
        return uri(getContext().getPackageName()).equals(uri)
            ? new File(getContext().getCacheDir(), UpdateDownload.FILE) : null;
    }

    @Override public String getType(Uri uri) {
        return file(uri) == null ? null : "application/vnd.android.package-archive";
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File file = file(uri);
        if (file == null || !"r".equals(mode)) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public Cursor query(Uri uri, String[] requested, String selection, String[] args, String sort) {
        File file = file(uri);
        if (file == null || !file.isFile()) return null;
        String[] columns = requested == null ? new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : requested;
        Object[] row = new Object[columns.length];
        for (int i = 0; i < columns.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(columns[i])) row[i] = file.getName();
            if (OpenableColumns.SIZE.equals(columns[i])) row[i] = file.length();
        }
        MatrixCursor cursor = new MatrixCursor(columns, 1);
        cursor.addRow(row);
        return cursor;
    }

    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String selection, String[] args) { throw new UnsupportedOperationException(); }
}
