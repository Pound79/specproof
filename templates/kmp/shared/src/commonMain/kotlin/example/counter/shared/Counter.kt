package example.counter.shared

class Counter {
    var value = 0
        private set

    fun increment() {
        value += 1
    }
}
