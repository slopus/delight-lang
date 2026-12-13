// The C interface of a Delight app built with `delight staticlib`.
//
// Calls on one handle must not overlap; a host makes them from one serial queue.
// Ops are JSON lines, one op per line: create, set, children, remove. Node 0 is
// the root. See runtime/src/ops.rs.

#ifndef DELIGHT_H
#define DELIGHT_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// Starts the app. The first ops describe its whole tree. Never returns 0.
uint64_t delight_open(void);
void delight_close(uint64_t handle);

// Runs the action of the button shown as `node`. False when the node is gone.
bool delight_tap(uint64_t handle, uint32_t node);

// The number of bytes of ops waiting, after taking the latest changes.
size_t delight_ops_len(uint64_t handle);

// Copies all waiting ops into `buf` and returns the bytes written, or 0 when
// `cap` is smaller than delight_ops_len reported.
size_t delight_ops_copy(uint64_t handle, uint8_t *buf, size_t cap);

#endif
