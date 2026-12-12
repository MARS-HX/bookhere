#ifndef BH_MODEL_TAR_H
#define BH_MODEL_TAR_H
#include <stddef.h>
// The staging directory is new and private to this extraction. read_exact returns
// zero on success, nonzero on cancellation, invalid input, or truncation.
typedef int (*BHTarRead)(void *input, unsigned char *bytes, size_t length);
const char *BHExtractModelTar(void *input, BHTarRead read_exact, const char *folder, const char *stage);
#endif
