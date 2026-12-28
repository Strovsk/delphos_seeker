mod calls;
mod config;
mod frameworks;
mod graph;
mod indexer;
mod languages;
mod links;
mod paths;
mod protocol;
mod scanner;
mod source;

fn main() {
    let threads = std::thread::available_parallelism().map_or(1, |n| n.get().saturating_sub(1).clamp(1, 8));
    rayon::ThreadPoolBuilder::new()
        .num_threads(threads)
        .stack_size(16 * 1024 * 1024)
        .build_global()
        .expect("thread pool");
    protocol::serve();
}
