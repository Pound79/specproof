package example.counter.test

import androidx.test.core.app.ActivityScenario
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.action.ViewActions.click
import androidx.test.espresso.assertion.ViewAssertions.matches
import androidx.test.espresso.matcher.ViewMatchers.isDisplayed
import androidx.test.espresso.matcher.ViewMatchers.withId
import androidx.test.espresso.matcher.ViewMatchers.withText
import example.counter.CounterActivity
import example.counter.R
import io.cucumber.java.After
import io.cucumber.java.en.Given
import io.cucumber.java.en.Then
import io.cucumber.java.en.When

class CounterSteps {
    private var activity: ActivityScenario<CounterActivity>? = null

    @Given("カウンターを開いて「{int}」と表示されている")
    fun openCounter(expected: Int) {
        activity = ActivityScenario.launch(CounterActivity::class.java)
        assertCount(expected)
    }

    @When("「増やす」ボタンを押す")
    fun pressIncrement() {
        onView(withText("増やす")).perform(click())
    }

    @Then("カウンターに「{int}」と表示される")
    fun assertCount(expected: Int) {
        onView(withId(R.id.count))
            .check(matches(isDisplayed()))
            .check(matches(withText(expected.toString())))
    }

    @After
    fun closeCounter() {
        activity?.close()
    }
}
