package com.finapp.javabackend.config;
import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
class ProductionSecurityGuardTest {
    private MockEnvironment valid() {return new MockEnvironment().withProperty("spring.datasource.password","a-long-random-database-password").withProperty("finapp.session.secure","true").withProperty("finapp.mail.mode","smtp").withProperty("finapp.internal.token","x".repeat(40)).withProperty("spring.mail.username","sender").withProperty("spring.mail.password","smtp-key").withProperty("finapp.security.allowed-origins","https://app.example");}
    @Test void acceptedExplicitProductionSettings() {assertDoesNotThrow(()->new ProductionSecurityGuard(valid()).run(null));}
    @Test void rejectedDevelopmentDefaultsAndUnsafeOrigins() {
        for(var property : new String[][]{{"spring.datasource.password","postgres"},{"finapp.mail.mode","console"},{"finapp.session.secure","false"},{"finapp.dev.seed-user","true"},{"finapp.internal.token",""},{"finapp.security.allowed-origins","http://localhost:8080"},{"finapp.security.allowed-origins","https://app.example/path"}}) assertThrows(IllegalStateException.class,()->new ProductionSecurityGuard(valid().withProperty(property[0],property[1])).run(null));
    }
}
