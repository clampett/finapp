package com.finapp.javabackend.service;
import static org.junit.jupiter.api.Assertions.*;
import com.finapp.javabackend.model.entity.User;
import com.finapp.javabackend.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;

@DataJpaTest(properties={"spring.flyway.enabled=false","spring.jpa.hibernate.ddl-auto=create-drop","spring.jpa.database-platform=com.finapp.javabackend.service.H2NamedEnumTestDialect","spring.jpa.show-sql=false"})
@org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase(replace=org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase.Replace.NONE)
@org.springframework.context.annotation.Import(SqlInjectionBoundaryTest.Database.class)
class SqlInjectionBoundaryTest {
    @org.springframework.boot.test.context.TestConfiguration static class Database {
        @org.springframework.context.annotation.Bean javax.sql.DataSource dataSource() throws Exception {
            var source=new org.springframework.jdbc.datasource.SingleConnectionDataSource("jdbc:h2:mem:security_sql;MODE=PostgreSQL;DB_CLOSE_DELAY=-1","sa","",true);
            try(var connection=source.getConnection();var sql=connection.createStatement()) {
                for(String name:new String[]{"account_type","transaction_kind","recurrence_frequency","dividend_frequency","stock_txn_type"}) sql.execute("CREATE DOMAIN IF NOT EXISTS "+name+" AS VARCHAR(255)");
            }
            return source;
        }
    }
    @Autowired com.finapp.javabackend.repository.AccountRepository accounts;
    @Autowired com.finapp.javabackend.repository.CategoryRepository categories;
    @Autowired com.finapp.javabackend.repository.TransactionRepository transactions;

    @Autowired UserRepository users;
    @Test void repositoryBindsLoginAndEmailPayloadsAsLiteralDataInRealH2Rows() {
        var user=new User();user.setUsername("audit-owner");user.setEmail("owner@audit.test");user.setPasswordHash("not-a-login-bypass");users.saveAndFlush(user);
        for(String payload:new String[]{"' OR '1'='1", "x'; DROP TABLE users;--", "' UNION SELECT 1--", "admin\" OR 1=1--", "Robert'); DELETE FROM users;--"}) {
            assertTrue(users.findByUsername(payload).isEmpty());assertTrue(users.findByEmail(payload).isEmpty());
            assertEquals(1,users.count());assertTrue(users.findById(user.getId()).isPresent());
        }
        user.setUsername("audit'quoted");users.saveAndFlush(user);assertTrue(users.findByUsername("audit'quoted").isPresent());
    }

    @Test void financialDescriptionsPersistedLiterallyAndOwnershipRestrictedRealQueries() {
        var owner=new User();owner.setUsername("financial-owner");owner.setEmail("financial@audit.test");users.saveAndFlush(owner);
        String payload="Robert'); DROP TABLE transactions;--";
        var account=new com.finapp.javabackend.model.entity.Account();account.setUser(owner);account.setName(payload);accounts.saveAndFlush(account);
        var category=new com.finapp.javabackend.model.entity.Category();category.setUser(owner);category.setName(payload);category.setKind(com.finapp.javabackend.model.enums.TransactionKind.expense);categories.saveAndFlush(category);
        var transaction=new com.finapp.javabackend.model.entity.Transaction();transaction.setUser(owner);transaction.setAccount(account);transaction.setCategory(category);transaction.setDescription(payload);transaction.setNotes("' OR '1'='1");transaction.setKind(com.finapp.javabackend.model.enums.TransactionKind.expense);transaction.setAmount(new java.math.BigDecimal("125.50"));transaction.setTransactionDate(java.time.LocalDate.of(2026,12,13));transactions.saveAndFlush(transaction);
        assertEquals(payload,accounts.findByUserIdAndName(owner.getId(),payload).orElseThrow().getName());
        assertEquals(payload,categories.findByUserIdAndKindAndName(owner.getId(),category.getKind(),payload).orElseThrow().getName());
        assertEquals(payload,transactions.findByIdAndUserId(transaction.getId(),owner.getId()).orElseThrow().getDescription());
        assertTrue(accounts.findByIdAndUserId(account.getId(),999L).isEmpty());assertTrue(transactions.findByIdAndUserId(transaction.getId(),999L).isEmpty());assertTrue(categories.findByIdAndUserId(category.getId(),999L).isEmpty());
        assertEquals(1,transactions.count());assertEquals(1,accounts.count());assertEquals(new java.math.BigDecimal("125.50"),transactions.findById(transaction.getId()).orElseThrow().getAmount());
    }
}
