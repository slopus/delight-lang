// The C interface of a Delight app built with `delight staticlib`.
//
// Calls on one handle must not overlap; a host makes them from one serial queue.
// Ops are JSON lines, one op per line: create, set, children, remove. Node 0 is
// the root. Events are JSON objects. See docs/protocol.md.

#ifndef DELIGHT_H
#define DELIGHT_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// Starts the first app linked into the library. The first ops describe its
// whole tree. Never returns 0.
uint64_t delight_open(void);

// Starts the app named in its `app` line (e.g. "Todo"), as UTF-8. Returns 0 when
// no linked app has that name.
uint64_t delight_open_app(const uint8_t *name, size_t len);

void delight_close(uint64_t handle);

// Runs the action of the node shown as `node`. False when the node is gone or
// has no action.
bool delight_tap(uint64_t handle, uint32_t node);

// Sends one JSON event: {"event":"tap","node":N}, {"event":"text","node":N,
// "value":"..."}, {"event":"submit","node":N} or {"event":"move","node":LIST,
// "from":I,"to":J}. False when the node is gone or the event is invalid.
bool delight_event(uint64_t handle, const uint8_t *json, size_t len);

// The number of bytes of ops waiting, after taking the latest changes.
size_t delight_ops_len(uint64_t handle);

// Copies all waiting ops into `buf` and returns the bytes written, or 0 when
// `cap` is smaller than delight_ops_len reported.
size_t delight_ops_copy(uint64_t handle, uint8_t *buf, size_t cap);

#endif
