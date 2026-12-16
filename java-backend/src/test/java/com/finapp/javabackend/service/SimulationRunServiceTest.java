package com.finapp.javabackend.service;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.finapp.javabackend.dto.SimulationRunModels.Save;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.web.server.ResponseStatusException;

class SimulationRunServiceTest {

    private SimulationRunService service;
    private JdbcTemplate db;
    private final ObjectMapper mapper = new ObjectMapper();

    @BeforeEach
    void prepare() throws Exception {
        var source = new SingleConnectionDataSource(
            "jdbc:h2:mem:runs" + UUID.randomUUID() + ";MODE=PostgreSQL",
            "sa",
            "",
            true
        );
        db = new JdbcTemplate(source);
        db.execute("CREATE TABLE users (id BIGINT PRIMARY KEY)");
        db.update("INSERT INTO users VALUES (1), (2)");
        db.execute(
            "CREATE TABLE simulation_runs (id BIGINT PRIMARY KEY, legacy_result VARCHAR(100))"
        );
        db.update("INSERT INTO simulation_runs VALUES (1, 'unchanged legacy result')");
        // Executed the actual migration so schema constraints were covered with the service behavior.
        ScriptUtils.executeSqlScript(
            source.getConnection(),
            new ClassPathResource("db/migration/V10__Saved_simulation_runs.sql")
        );
        // Matched PostgreSQL's generated constraint name before applying the real upgrade in H2.
        String oldKind = db.queryForObject(
            "SELECT tc.CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc JOIN INFORMATION_SCHEMA.CHECK_CONSTRAINTS cc ON tc.CONSTRAINT_NAME=cc.CONSTRAINT_NAME WHERE tc.TABLE_NAME='SIMULATION_RUN_SNAPSHOTS' AND cc.CHECK_CLAUSE LIKE '%KIND%'",
            String.class
        );
        db.execute(
            "ALTER TABLE simulation_run_snapshots RENAME CONSTRAINT " +
                oldKind +
                " TO simulation_run_snapshots_kind_check"
        );
        ScriptUtils.executeSqlScript(
            source.getConnection(),
            new ClassPathResource("db/migration/V12__Save_debt_payoff_runs.sql")
        );
        String oldResultLimit = db.queryForObject(
            "SELECT tc.CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc JOIN INFORMATION_SCHEMA.CHECK_CONSTRAINTS cc ON tc.CONSTRAINT_NAME=cc.CONSTRAINT_NAME WHERE tc.TABLE_NAME='SIMULATION_RUN_SNAPSHOTS' AND cc.CHECK_CLAUSE LIKE '%RESULT_JSON%'",
            String.class
        );
        db.execute(
            "ALTER TABLE simulation_run_snapshots RENAME CONSTRAINT " +
                oldResultLimit +
                " TO simulation_run_snapshots_result_json_check"
        );
        ScriptUtils.executeSqlScript(
            source.getConnection(),
            new ClassPathResource("db/migration/V13__Expand_saved_simulation_result_limit.sql")
        );
        service = new SimulationRunService(db, mapper);
    }

    private Save request() throws Exception {
        var inputs = mapper.readTree(
            "{\"years\":1,\"sim_type\":\"monte_carlo\",\"inflation_rate\":0}"
        );
        var result = mapper.readTree(
            "{\"status\":\"success\",\"model_version\":3,\"monte_carlo\":[{\"year\":0,\"p10\":0,\"p50\":0,\"p90\":0,\"reference\":0},{\"year\":1,\"p10\":-100,\"p50\":200,\"p90\":400,\"reference\":100}]}"
        );
        ((com.fasterxml.jackson.databind.node.ObjectNode) result).set("inputs", inputs);
        return new Save("First what-if", "monte_carlo", inputs, result);
    }

    @Test
    void preservedLegacySimulationRecords() {
        assertEquals(
            "unchanged legacy result",
            db.queryForObject(
                "SELECT legacy_result FROM simulation_runs WHERE id = 1",
                String.class
            )
        );
    }

    @Test
    void savedListedReopenedRenamedAndDeletedImmutableForecast() throws Exception {
        var saved = service.save(1, request());
        assertEquals(200, saved.summary().p50());
        assertEquals(1, service.list(1, 0, 12).total());
        assertEquals(request().inputs(), service.get(1, saved.summary().id()).inputs());
        assertEquals("New title", service.rename(1, saved.summary().id(), "New title").title());
        assertEquals(request().result(), service.get(1, saved.summary().id()).result());
        service.delete(1, saved.summary().id());
        assertEquals(0, service.list(1, 0, 12).total());
    }

    @Test
    void blockedCrossAccountReadsRenamesAndDeletes() throws Exception {
        var id = service.save(1, request()).summary().id();
        assertEquals(0, service.list(2, 0, 12).total());
        for (Runnable action : java.util.List.<Runnable>of(
            () -> service.get(2, id),
            () -> service.rename(2, id, "Stolen"),
            () -> service.delete(2, id)
        )) {
            assertEquals(
                404,
                assertThrows(ResponseStatusException.class, action::run).getStatusCode().value()
            );
        }
        assertEquals(1, service.list(1, 0, 12).total());
    }

    @Test
    void rejectedIncompleteMismatchedAndOversizedResults() throws Exception {
        var original = request();
        assertThrows(ResponseStatusException.class, () ->
            service.save(1, new Save("", original.kind(), original.inputs(), original.result()))
        );
        assertThrows(ResponseStatusException.class, () ->
            service.save(1, new Save("Bad", "debt", original.inputs(), original.result()))
        );
        ((com.fasterxml.jackson.databind.node.ObjectNode) original.inputs()).put("years", 2);
        assertThrows(ResponseStatusException.class, () -> service.save(1, original));
        var oversized = request();
        ((com.fasterxml.jackson.databind.node.ObjectNode) oversized.result()).put(
            "oversized",
            "x".repeat(524289)
        );
        assertEquals(
            413,
            assertThrows(ResponseStatusException.class, () -> service.save(1, oversized))
                .getStatusCode()
                .value()
        );
        assertThrows(ResponseStatusException.class, () -> service.list(1, -1, 12));
    }

    @Test
    void treatedSqlInjectionAsTitleTextAndEnforcedQuota() throws Exception {
        var original = request();
        var title = "'; DROP TABLE simulation_runs; --";
        assertEquals(
            title,
            service
                .save(1, new Save(title, original.kind(), original.inputs(), original.result()))
                .summary()
                .title()
        );
        for (int i = 1; i < 100; i++) service.save(1, request());
        assertEquals(
            409,
            assertThrows(ResponseStatusException.class, () -> service.save(1, request()))
                .getStatusCode()
                .value()
        );
        assertEquals(100, service.list(1, 0, 25).total());
    }

    @Test
    void savedAndReopenedDebtWithSelectedStrategyAndValidatedSchedules() throws Exception {
        var inputs = mapper.readTree(
            "{\"years\":1,\"sim_type\":\"debt\",\"debt_strategy\":\"snowball\"}"
        );
        var result = mapper.readTree(
            "{\"status\":\"success\",\"model_version\":3,\"debt_labels\":{\"loan\":\"Loan\"}}"
        );
        var object = (com.fasterxml.jackson.databind.node.ObjectNode) result;
        object.set("inputs", inputs);
        var debt = object.putObject("debt");
        var summaries = object.putObject("debt_summary");
        for (String strategy : new String[] { "avalanche", "snowball" }) {
            var rows = debt.putArray(strategy);
            rows.addObject().put("month", 0).put("freed_cash_flow", 0).put("loan", 100);
            rows.addObject().put("month", 1).put("freed_cash_flow", 100).put("loan", 0);
            summaries
                .putObject(strategy)
                .put("paid_off", true)
                .put("months", 1)
                .put("remaining_balance", 0)
                .put("total_interest", 1)
                .put("monthly_budget", 101);
        }
        var saved = service.save(1, new Save("Saved debt", "debt", inputs, result));
        assertEquals("debt", saved.summary().kind());
        assertEquals(
            "snowball",
            service.get(1, saved.summary().id()).inputs().path("debt_strategy").asText()
        );
        assertEquals(0, saved.summary().p50());
        ((com.fasterxml.jackson.databind.node.ObjectNode) debt.path("snowball").get(1)).put(
            "loan",
            20
        );
        assertThrows(ResponseStatusException.class, () ->
            service.save(1, new Save("Broken debt", "debt", inputs, result))
        );
        assertEquals(1, service.list(1, 0, 12).total());
    }

    @Test
    void savedMultiLoanFiftyYearDebtOver512KbWhileBoundingWealthRuns() throws Exception {
        var inputs = mapper.readTree(
            "{\"years\":50,\"sim_type\":\"debt\",\"debt_strategy\":\"avalanche\"}"
        );
        var result = mapper.createObjectNode();
        result.put("status", "success").put("model_version", 3).set("inputs", inputs);
        var labels = result.putObject("debt_labels");
        for (int i = 0; i < 20; i++) labels.put(
            String.format("00000000-0000-0000-0000-%012d", i),
            "Loan " + i
        );
        var debt = result.putObject("debt");
        var summaries = result.putObject("debt_summary");
        for (String strategy : new String[] { "avalanche", "snowball" }) {
            var rows = debt.putArray(strategy);
            for (int month = 0; month <= 600; month++) {
                var row = rows.addObject().put("month", month).put("freed_cash_flow", 0);
                for (int i = 0; i < 20; i++) row.put(
                    String.format("00000000-0000-0000-0000-%012d", i),
                    month == 600 ? 0 : 1000
                );
            }
            summaries
                .putObject(strategy)
                .put("paid_off", true)
                .put("months", 600)
                .put("remaining_balance", 0)
                .put("total_interest", 500)
                .put("monthly_budget", 400);
        }
        assertTrue(result.toString().length() > 524288);
        var saved = service.save(1, new Save("Large debt schedule", "debt", inputs, result));
        assertEquals("debt", saved.summary().kind());
        assertEquals(50, saved.summary().years());

        var wealth = request();
        ((com.fasterxml.jackson.databind.node.ObjectNode) wealth.result()).put(
            "padding",
            "x".repeat(524288)
        );
        var tooLarge = assertThrows(ResponseStatusException.class, () -> service.save(1, wealth));
        assertEquals(413, tooLarge.getStatusCode().value());
    }

    @Test void sqlInjectionInTitlesAndIdsStayedLiteralAndCouldNotCrossOwners() throws Exception {
        var original=request();
        String title="Robert'); DROP TABLE simulation_run_snapshots;--";
        var saved=service.save(1,new Save(title,original.kind(),original.inputs(),original.result()));
        assertEquals(title,service.get(1,saved.summary().id()).summary().title());
        for(String payload:new String[]{"' OR '1'='1", "x'; DELETE FROM simulation_run_snapshots;--", "' UNION SELECT * FROM users--"}) {
            assertThrows(ResponseStatusException.class,()->service.get(1,payload));
            assertThrows(ResponseStatusException.class,()->service.delete(1,payload));
            assertEquals(1,service.list(1,0,12).total());
        }
        assertThrows(ResponseStatusException.class,()->service.get(2,saved.summary().id()));
        assertThrows(ResponseStatusException.class,()->service.delete(2,saved.summary().id()));
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM simulation_run_snapshots",Integer.class));
    }
}
