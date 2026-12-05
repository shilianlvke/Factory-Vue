//! 阶段二示例插件：电弧熔炉。
//!
//! ABI v1 的最小实现：
//! - 控制面：`plugin_register` 返回扩展声明；
//! - 热路径：`plugin_building_tick` 维护炉温并返回速度倍率；
//! - 副产物：`plugin_recipe_complete` 经受限库存 API 写入炉渣；
//! - 全局机制：`plugin_tick` 推进环境温度；
//! - UI：`plugin_ui_snapshot` 返回只读快照 JSON；
//! - 存档：`plugin_state_ptr/len` 暴露固定状态区。
//!
//! 不链接 WASI，不使用墙钟、网络、文件或未播种随机。

#![allow(static_mut_refs)]

use core::ptr;

#[link(wasm_import_module = "env")]
extern "C" {
    fn host_log(ptr: *const u8, len: usize);
    fn host_inventory_get(item_ptr: *const u8, item_len: usize) -> f64;
    fn host_inventory_add(item_ptr: *const u8, item_len: usize, amount: f64);
    fn host_rng_u32() -> u32;
}

const INPUT_CAP: usize = 4096;
const OUTPUT_CAP: usize = 8192;
const SLOT_COUNT: usize = 1024;
const STATE_LEN: usize = SLOT_COUNT * 4;

static mut INPUT: [u8; INPUT_CAP] = [0; INPUT_CAP];
static mut OUTPUT: [u8; OUTPUT_CAP] = [0; OUTPUT_CAP];
static mut TEMPS: [f32; SLOT_COUNT] = [0.2; SLOT_COUNT];
static mut AMBIENT: f32 = 0.5;
static mut LAST_TICK: u32 = 0;

const REGISTRATION: &[u8] = br#"{"behaviors":["example-arc-furnace:arcSmelter"],"systems":["example-arc-furnace:weather"],"commands":["example-arc-furnace:purge"],"ui":["example-arc-furnace:arcPanel"]}"#;

const SLAG_ITEM: &[u8] = b"example-arc-furnace:arcSlag";

fn input_slice(len: usize) -> &'static [u8] {
    let n = len.min(INPUT_CAP);
    unsafe { core::slice::from_raw_parts(INPUT.as_ptr(), n) }
}

fn write_output(bytes: &[u8]) -> i32 {
    let n = bytes.len().min(OUTPUT_CAP);
    unsafe {
        ptr::copy_nonoverlapping(bytes.as_ptr(), OUTPUT.as_mut_ptr(), n);
    }
    n as i32
}

fn hash_bytes(bytes: &[u8]) -> u32 {
    let mut hash: u32 = 0x811c9dc5;
    let mut index = 0usize;
    while index < bytes.len() {
        hash ^= bytes[index] as u32;
        hash = hash.wrapping_mul(0x01000193);
        index += 1;
    }
    hash
}

fn slot_of(bytes: &[u8]) -> usize {
    (hash_bytes(bytes) as usize) & (SLOT_COUNT - 1)
}

fn id_part(payload: &[u8]) -> &[u8] {
    let mut end = payload.len();
    let mut index = 0usize;
    while index < payload.len() {
        if payload[index] == b'|' {
            end = index;
            break;
        }
        index += 1;
    }
    &payload[..end]
}

#[no_mangle]
pub extern "C" fn plugin_api_version() -> i32 {
    1
}

#[no_mangle]
pub extern "C" fn plugin_input_ptr() -> *mut u8 {
    unsafe { INPUT.as_mut_ptr() }
}

#[no_mangle]
pub extern "C" fn plugin_input_cap() -> usize {
    INPUT_CAP
}

#[no_mangle]
pub extern "C" fn plugin_output_ptr() -> *mut u8 {
    unsafe { OUTPUT.as_mut_ptr() }
}

#[no_mangle]
pub extern "C" fn plugin_output_cap() -> usize {
    OUTPUT_CAP
}

#[no_mangle]
pub extern "C" fn plugin_register() -> i32 {
    write_output(REGISTRATION)
}

#[no_mangle]
pub extern "C" fn plugin_tick(tick: u32, _dt_milli: u32) -> i32 {
    // 1200 tick 为一个环境温度周期，纯确定性三角波。
    let phase = (tick % 1200) as f32 / 1200.0;
    let ambient = if phase < 0.5 {
        0.35 + phase * 0.8
    } else {
        0.75 - (phase - 0.5) * 0.8
    };
    unsafe {
        AMBIENT = ambient;
        LAST_TICK = tick;
    }
    0
}

#[no_mangle]
pub extern "C" fn plugin_building_tick(id_len: usize, dt_milli: u32, power_permille: u32) -> f64 {
    let id = input_slice(id_len);
    let slot = slot_of(id);
    let dt = (dt_milli as f32 / 1000.0).max(0.0);
    let power = (power_permille as f32 / 1000.0).clamp(0.0, 1.0);
    unsafe {
        let ambient = AMBIENT;
        let current = TEMPS[slot];
        let target = if power > 0.01 {
            0.25 + power * 0.95 + ambient * 0.25
        } else {
            0.18 + ambient * 0.1
        };
        // 指数趋近目标温度：在线小步与离线大步使用同一公式，不需要额外钳制。
        let response = 1.0 - (-dt * 0.7).exp();
        let next = current + (target - current) * response;
        TEMPS[slot] = next.clamp(0.05, 1.5);
        let speed = 0.75 + TEMPS[slot] as f64 * 0.75;
        speed.clamp(0.75, 1.9)
    }
}

#[no_mangle]
pub extern "C" fn plugin_recipe_complete(id_len: usize, _slot_index: u32) -> i32 {
    let id = id_part(input_slice(id_len));
    let slot = slot_of(id);
    unsafe {
        // 高温时更容易排出炉渣；随机数由宿主种子驱动。
        let threshold = if TEMPS[slot] > 0.9 { 35 } else { 18 };
        if host_rng_u32() % 100 < threshold {
            host_inventory_add(SLAG_ITEM.as_ptr(), SLAG_ITEM.len(), 1.0);
        }
    }
    0
}

#[no_mangle]
pub extern "C" fn plugin_command(command_len: usize) -> i32 {
    let command = input_slice(command_len);
    let prefix = b"example-arc-furnace:purge";
    if command.len() < prefix.len() || &command[..prefix.len()] != prefix {
        return -1;
    }
    let building_id = if command.len() > prefix.len() + 1 && command[prefix.len()] == b':' {
        &command[prefix.len() + 1..]
    } else {
        &[]
    };
    let slot = slot_of(building_id);
    unsafe {
        TEMPS[slot] = 0.12;
        let message = b"arc furnace pressure purged";
        host_log(message.as_ptr(), message.len());
    }
    0
}

#[no_mangle]
pub extern "C" fn plugin_ui_snapshot(id_len: usize) -> i32 {
    let id = input_slice(id_len);
    let slot = slot_of(id);
    unsafe {
        let temp = TEMPS[slot];
        let status = if temp < 0.35 {
            "冷炉"
        } else if temp < 0.9 {
            "加热中"
        } else {
            "高温"
        };
        let speed = (0.75 + temp as f64 * 0.75).clamp(0.75, 1.9);
        let slag = host_inventory_get(SLAG_ITEM.as_ptr(), SLAG_ITEM.len()).max(0.0);
        let json = format!(
            "{{\"temperature\":{:.3},\"ambient\":{:.3},\"status\":\"{}\",\"speed\":{:.3},\"slag\":{:.0},\"tickMs\":0}}",
            temp, AMBIENT, status, speed, slag
        );
        write_output(json.as_bytes())
    }
}

#[no_mangle]
pub extern "C" fn plugin_state_ptr() -> *mut u8 {
    unsafe { TEMPS.as_mut_ptr() as *mut u8 }
}

#[no_mangle]
pub extern "C" fn plugin_state_len() -> usize {
    STATE_LEN
}

#[no_mangle]
pub extern "C" fn plugin_load(len: usize) -> i32 {
    let n = len.min(STATE_LEN);
    unsafe {
        ptr::copy_nonoverlapping(INPUT.as_ptr(), TEMPS.as_mut_ptr() as *mut u8, n);
    }
    0
}
