package example.counter.test

import io.cucumber.junit.CucumberOptions

@CucumberOptions(
    features = ["features"],
    glue = ["example.counter.test"],
    tags = "not @draft and not @human and not @out-of-scope",
)
class CounterSuite
