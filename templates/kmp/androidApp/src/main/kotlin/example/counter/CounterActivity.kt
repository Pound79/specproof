package example.counter

import android.app.Activity
import android.os.Bundle
import android.widget.Button
import android.widget.TextView
import example.counter.shared.Counter

class CounterActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.counter)

        val counter = Counter()
        val count = findViewById<TextView>(R.id.count)
        count.text = counter.value.toString()
        findViewById<Button>(R.id.increment).setOnClickListener {
            counter.increment()
            count.text = counter.value.toString()
        }
    }
}
